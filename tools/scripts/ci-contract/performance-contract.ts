import * as ts from '#typescript-parser'

import { diagnostic, isRecord } from './types.ts'
import type { Diagnostic } from './types.ts'

const approvedWork: Readonly<
  Record<
    string,
    Readonly<Record<string, Readonly<Record<string, number | 'size'>>>>
  >
> = {
  initial: {
    domain: {
      readonlyTransactions: 12,
      sessionCalls: 12,
      pageQueries: 2,
      pendingOperations: 0,
    },
    custom: {
      readonlyTransactions: 37,
      sessionCalls: 37,
      pageQueries: 2,
      pendingOperations: 0,
    },
  },
  search: {
    domain: {
      readonlyTransactions: 1,
    },
    custom: {
      readonlyTransactions: 6,
    },
  },
  'category-switch': {
    domain: {
      readonlyTransactions: 0,
      sessionCalls: 0,
      pageQueries: 0,
      pendingOperations: 0,
    },
    custom: {
      readonlyTransactions: 0,
      sessionCalls: 0,
      pageQueries: 0,
      pendingOperations: 0,
    },
  },
  'bulk-open': {
    backgroundTabs: {
      peakPendingCreates: 5,
      createdTabs: 'size',
      opened: 'size',
      failed: 0,
      remaining: 'size',
      pendingOperations: 0,
    },
  },
}

// baselineの観測workが承認済み上限より小さいcaseは、現行baseline値を別途固定する。
// 上限内でもこの値を超えるbaseline更新は、観測の悪化として拒否する。
const approvedBaselineOverrides: Readonly<Record<string, number>> = {
  'search/domain/readonlyTransactions': 0,
}

const baselinePath = 'docs/testing/performance-budget-baseline.json'

// レポート実装とは独立した、承認済みの計測対象とサンプル数。
const requiredIds = [
  ...['initial', 'search', 'category-switch'].flatMap((scenario) =>
    [1000, 10000].flatMap((size) =>
      ['domain', 'custom'].map((mode) => `${scenario}/${size}/${mode}`),
    ),
  ),
  ...[1000, 10000].map((size) => `bulk-open/${size}/backgroundTabs`),
]

const validBaselineEnvelope = (
  baseline: Readonly<Record<string, unknown>>,
): boolean => {
  const environment = baseline.environment
  return (
    baseline.schemaVersion === 1 &&
    baseline.repeatCount === 3 &&
    baseline.sampleCount === 42 &&
    typeof baseline.sourceRevision === 'string' &&
    /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/iu.test(baseline.sourceRevision) &&
    isRecord(environment) &&
    ['platform', 'browserVersion', 'nodeVersion', 'bunVersion'].every(
      (key) =>
        typeof environment[key] === 'string' &&
        environment[key].trim().length > 0,
    ) &&
    Array.isArray(baseline.failures) &&
    baseline.failures.length === 0
  )
}

const baselineCaseMessages = (entry: unknown, seen: Set<string>): string[] => {
  if (!isRecord(entry) || typeof entry.id !== 'string') {
    return ['Invalid performance case']
  }
  const messages: string[] = []
  if (seen.has(entry.id) || !requiredIds.includes(entry.id)) {
    messages.push(`Duplicate or unknown case: ${entry.id}`)
  }
  seen.add(entry.id)
  const [scenario, size, mode] = entry.id.split('/')
  if (
    entry.scenario !== scenario ||
    entry.size !== Number(size) ||
    entry.mode !== mode ||
    entry.count !== 3
  ) {
    messages.push(`Invalid case dimensions or repeats: ${entry.id}`)
  }
  if (!validBaselineObservation(entry, scenario, mode, Number(size))) {
    messages.push(`Invalid work or duration evidence: ${entry.id}`)
  }
  return messages
}

/** baseline の観測時間ではなく、対象 matrix の欠落と重複を拒否する。 */
export const validatePerformanceBaseline = (
  baseline: Readonly<Record<string, unknown>>,
): Diagnostic[] => {
  const fail = (message: string): Diagnostic =>
    diagnostic('gate-performance', baselinePath, message)

  if (!Array.isArray(baseline.cases)) {
    return [fail('Missing performance case matrix')]
  }
  const seen = new Set<string>()
  const issues: Diagnostic[] = []
  if (!validBaselineEnvelope(baseline)) {
    issues.push(fail('Invalid baseline envelope'))
  }
  const cases: unknown[] = Array.isArray(baseline.cases) ? baseline.cases : []
  for (const entry of cases) {
    issues.push(...baselineCaseMessages(entry, seen).map(fail))
  }
  for (const id of requiredIds) {
    if (!seen.has(id)) {
      issues.push(fail(`Missing required case: ${id}`))
    }
  }
  return issues
}

const nonnegative = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0

const validBaselineObservation = (
  entry: Record<string, unknown>,
  scenario: string | undefined,
  mode: string | undefined,
  size: number,
): boolean => {
  const duration = entry.durationMs
  const work = entry.work
  const limits = scenario && mode ? approvedWork[scenario]?.[mode] : undefined
  if (
    !limits ||
    !isRecord(work) ||
    !isRecord(duration) ||
    !nonnegative(duration.median) ||
    !nonnegative(duration.p95) ||
    duration.median > duration.p95 ||
    !Object.values(work).every(
      (value) => nonnegative(value) && Number.isSafeInteger(value),
    )
  ) {
    return false
  }
  return Object.entries(limits).every(([key, limit]) => {
    const actual = work[key]
    const override =
      scenario && mode
        ? approvedBaselineOverrides[`${scenario}/${mode}/${key}`]
        : undefined
    const expected = override ?? (limit === 'size' ? size : limit)
    return (
      nonnegative(actual) &&
      (scenario === 'bulk-open' && key !== 'peakPendingCreates'
        ? actual === expected
        : actual <= expected)
    )
  })
}

// 実行コードを評価せず、TS ASTから承認済み定数の変更を検査する。
// report.tsの静的宣言を対象とし、式の任意実行や文字列検索では代替しない。
const parse = (file: string, source: string): ts.SourceFile =>
  ts.parseSourceFile(file, source)

const declaration = (
  source: ts.SourceFile,
  name: string,
): ts.Expression | undefined => {
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) {
      continue
    }
    for (const entry of statement.declarationList.declarations) {
      if (ts.isIdentifier(entry.name) && entry.name.text === name) {
        return entry.initializer
      }
    }
  }
  return undefined
}

const literalObject = (
  node: ts.ObjectLiteralExpression,
  source: ts.SourceFile,
  depth: number,
): Record<string, unknown> | undefined => {
  const pairs: [string, unknown][] = []
  for (const property of node.properties) {
    if (
      !ts.isPropertyAssignment(property) ||
      !(ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))
    ) {
      return undefined
    }
    pairs.push([
      property.name.text,
      literal(property.initializer, source, depth + 1),
    ])
  }
  return new Set(pairs.map(([key]) => key)).size === pairs.length
    ? Object.fromEntries(pairs)
    : undefined
}

const literal = (
  node: ts.Expression | undefined,
  source: ts.SourceFile,
  depth = 0,
): unknown => {
  if (!node || depth > 12) {
    return undefined
  }
  if (
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isParenthesizedExpression(node)
  ) {
    return literal(node.expression, source, depth + 1)
  }
  if (ts.isStringLiteral(node)) {
    return node.text
  }
  if (ts.isNumericLiteral(node)) {
    return Number(node.text)
  }
  if (node.kind === ts.SyntaxKind.TrueKeyword) {
    return true
  }
  if (node.kind === ts.SyntaxKind.FalseKeyword) {
    return false
  }
  if (ts.isIdentifier(node)) {
    return literal(declaration(source, node.text), source, depth + 1)
  }
  if (!ts.isObjectLiteralExpression(node)) {
    return undefined
  }
  return literalObject(node, source, depth)
}

const sameValue = (left: unknown, right: unknown): boolean => {
  if (left === right) {
    return true
  }
  if (!isRecord(left) || !isRecord(right)) {
    return false
  }
  return (
    Object.keys(left).length === Object.keys(right).length &&
    Object.entries(right).every(
      ([key, value]) => Object.hasOwn(left, key) && sameValue(left[key], value),
    )
  )
}

type CaseArray = readonly CaseValue[]
type CaseRecord = {
  readonly [key: string]: CaseValue
}
type CaseValue = string | number | boolean | CaseArray | CaseRecord

const isCaseArray = (value: CaseValue | undefined): value is CaseArray =>
  Array.isArray(value)

type CaseEnvironment = ReadonlyMap<string, CaseValue>

const evaluateArray = (
  node: ts.ArrayLiteralExpression,
  source: ts.SourceFile,
  env: CaseEnvironment,
  depth: number,
): CaseValue | undefined => {
  const values: CaseValue[] = []
  for (const element of node.elements) {
    if (ts.isSpreadElement(element)) {
      const spread = evaluateCases(element.expression, source, env, depth + 1)
      if (!isCaseArray(spread)) {
        return undefined
      }
      values.push(...spread)
    } else {
      const value = evaluateCases(element, source, env, depth + 1)
      if (value === undefined) {
        return undefined
      }
      values.push(value)
    }
  }
  return values
}

const evaluateProperty = (
  property: ts.ObjectLiteralElementLike,
  source: ts.SourceFile,
  env: CaseEnvironment,
  depth: number,
): readonly [string, CaseValue] | undefined => {
  if (
    !ts.isPropertyAssignment(property) &&
    !ts.isShorthandPropertyAssignment(property)
  ) {
    return undefined
  }
  const nameNode = property.name
  if (!ts.isIdentifier(nameNode)) {
    return undefined
  }
  const value = ts.isPropertyAssignment(property)
    ? evaluateCases(property.initializer, source, env, depth + 1)
    : (env.get(nameNode.text) ??
      evaluateCases(declaration(source, nameNode.text), source, env, depth + 1))
  return value === undefined ? undefined : [nameNode.text, value]
}

const evaluateObject = (
  node: ts.ObjectLiteralExpression,
  source: ts.SourceFile,
  env: CaseEnvironment,
  depth: number,
): CaseValue | undefined => {
  const pairs: [string, CaseValue][] = []
  for (const property of node.properties) {
    const pair = evaluateProperty(property, source, env, depth)
    if (!pair) {
      return undefined
    }
    pairs.push([pair[0], pair[1]])
  }
  return Object.fromEntries(pairs)
}

const evaluateTemplate = (
  node: ts.TemplateExpression,
  source: ts.SourceFile,
  env: CaseEnvironment,
  depth: number,
): CaseValue | undefined => {
  let text = node.head.text
  for (const span of node.templateSpans) {
    const value = evaluateCases(span.expression, source, env, depth + 1)
    if (typeof value !== 'string' && typeof value !== 'number') {
      return undefined
    }
    text += String(value) + span.literal.text
  }
  return text
}

/**
 * map / flatMap コールバックの評価対象の式を返す。ブロック形式は単一の
 * return 文だけを許可し、if 等の制御フローを含むブロックは、先頭の
 * return だけでは実行時結果を再現できないため fail closed にする。
 */
const callbackBody = (
  callback: ts.ArrowFunction,
): ts.Expression | undefined => {
  if (!ts.isBlock(callback.body)) {
    return callback.body
  }
  const only = callback.body.statements[0]
  return callback.body.statements.length === 1 &&
    only &&
    ts.isReturnStatement(only)
    ? only.expression
    : undefined
}

const evaluateMapCall = (
  node: ts.CallExpression,
  source: ts.SourceFile,
  env: CaseEnvironment,
  depth: number,
): CaseValue | undefined => {
  if (!ts.isPropertyAccessExpression(node.expression)) {
    return undefined
  }
  const method = node.expression.name.text
  const callback = node.arguments[0]
  if (
    (method !== 'map' && method !== 'flatMap') ||
    !callback ||
    !ts.isArrowFunction(callback)
  ) {
    return undefined
  }
  const target = evaluateCases(
    node.expression.expression,
    source,
    env,
    depth + 1,
  )
  if (!isCaseArray(target)) {
    return undefined
  }
  const parameter = callback.parameters[0]
  if (!parameter || !ts.isIdentifier(parameter.name)) {
    return undefined
  }
  const body = callbackBody(callback)
  if (!body) {
    return undefined
  }
  const values: CaseValue[] = []
  for (const element of target) {
    const next = new Map(env)
    next.set(parameter.name.text, element)
    const value = evaluateCases(body, source, next, depth + 1)
    if (value === undefined) {
      return undefined
    }
    if (method === 'flatMap') {
      if (!isCaseArray(value)) {
        return undefined
      }
      values.push(...value)
    } else {
      values.push(value)
    }
  }
  return values
}

const primitiveValue = (node: ts.Expression): CaseValue | undefined => {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text
  }
  if (ts.isNumericLiteral(node)) {
    return Number(node.text)
  }
  if (node.kind === ts.SyntaxKind.TrueKeyword) {
    return true
  }
  if (node.kind === ts.SyntaxKind.FalseKeyword) {
    return false
  }
  return undefined
}

// REQUIRED_CASESの生成式だけを対象とする制限付き評価器。
// 対応しない式はundefinedを返し、呼び出し側でfail closedにする。
const evaluateCases = (
  node: ts.Expression | undefined,
  source: ts.SourceFile,
  env: CaseEnvironment,
  depth = 0,
): CaseValue | undefined => {
  if (!node || depth > 25) {
    return undefined
  }
  if (
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isParenthesizedExpression(node)
  ) {
    return evaluateCases(node.expression, source, env, depth + 1)
  }
  const primitive = primitiveValue(node)
  if (primitive !== undefined) {
    return primitive
  }
  if (ts.isIdentifier(node)) {
    return (
      env.get(node.text) ??
      evaluateCases(declaration(source, node.text), source, env, depth + 1)
    )
  }
  if (ts.isArrayLiteralExpression(node)) {
    return evaluateArray(node, source, env, depth)
  }
  if (ts.isObjectLiteralExpression(node)) {
    return evaluateObject(node, source, env, depth)
  }
  if (ts.isTemplateExpression(node)) {
    return evaluateTemplate(node, source, env, depth)
  }
  if (ts.isCallExpression(node)) {
    return evaluateMapCall(node, source, env, depth)
  }
  return undefined
}

// REQUIRED_CASESの生成結果が承認済み14件と完全一致するかを確認する。
const requiredCaseIds = (source: ts.SourceFile): string[] | undefined => {
  const value = evaluateCases(
    declaration(source, 'REQUIRED_CASES'),
    source,
    new Map(),
  )
  if (!isCaseArray(value)) {
    return undefined
  }
  const ids: string[] = []
  for (const entry of value) {
    if (!isRecord(entry) || typeof entry.id !== 'string') {
      return undefined
    }
    ids.push(entry.id)
  }
  return ids
}

/**
 * オブジェクトリテラルのプロパティを記述順に評価し、key の実効値を返す。
 * 直接指定と spread の双方で後勝ちとし、解決できない spread は
 * fail closed として undefined を返す。
 */
const effectiveProperty = (
  properties: ts.NodeArray<ts.ObjectLiteralElementLike>,
  source: ts.SourceFile,
  key: string,
  depth: number,
): { readonly resolved: boolean; readonly value: unknown } => {
  let resolved = true
  let value: unknown
  for (const item of properties) {
    if (ts.isSpreadAssignment(item)) {
      const spread = item.expression
      let target: ts.ObjectLiteralExpression | undefined
      if (ts.isObjectLiteralExpression(spread)) {
        target = spread
      } else if (ts.isIdentifier(spread)) {
        target = objectLiteralDeclaration(source, spread.text)
      }
      if (!target || depth > 5) {
        resolved = false
        continue
      }
      const inner = effectiveProperty(target.properties, source, key, depth + 1)
      if (!inner.resolved) {
        resolved = false
      }
      if (inner.value !== undefined) {
        value = inner.value
      }
      continue
    }
    if (
      ts.isPropertyAssignment(item) &&
      (ts.isIdentifier(item.name) || ts.isStringLiteral(item.name)) &&
      item.name.text === key
    ) {
      value = literal(item.initializer, source)
    }
  }
  return { resolved, value }
}

/** トップレベルの const 宣言からオブジェクトリテラル初期化子を探す。 */
const objectLiteralDeclaration = (
  source: ts.SourceFile,
  name: string,
): ts.ObjectLiteralExpression | undefined => {
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) {
      continue
    }
    for (const item of statement.declarationList.declarations) {
      if (
        ts.isIdentifier(item.name) &&
        item.name.text === name &&
        item.initializer &&
        ts.isObjectLiteralExpression(item.initializer)
      ) {
        return item.initializer
      }
    }
  }
  return undefined
}

const configProperty = (source: ts.SourceFile, key: string): unknown => {
  const exported = source.statements.find(ts.isExportAssignment)
  const call = exported?.expression
  const argument =
    call && ts.isCallExpression(call) ? call.arguments[0] : undefined
  if (!argument || !ts.isObjectLiteralExpression(argument)) {
    return undefined
  }
  const effective = effectiveProperty(argument.properties, source, key, 0)
  return effective.resolved ? effective.value : undefined
}

/** Work 上限とPlaywright設定の弱体化を独立CLIで拒否する。 */
export const validatePerformanceSources = (
  report: string,
  config: string,
): Diagnostic[] => {
  const reportFile = 'tools/performance-budget/report.ts'
  const reportAst = parse(reportFile, report)
  const work = literal(declaration(reportAst, 'WORK_BUDGETS'), reportAst)
  const caseIds = requiredCaseIds(reportAst)
  const configFile = 'playwright.budget.config.ts'
  const configAst = parse(configFile, config)
  const property = (key: string): unknown => configProperty(configAst, key)
  return [
    ...(caseIds &&
    caseIds.length === requiredIds.length &&
    requiredIds.every((id) => caseIds.includes(id))
      ? []
      : [
          diagnostic(
            'gate-performance-cases',
            reportFile,
            'Required performance case matrix changed',
          ),
        ]),
    ...(sameValue(work, approvedWork)
      ? []
      : [
          diagnostic(
            'gate-performance-work',
            reportFile,
            'Approved work limits changed',
          ),
        ]),
    ...(property('workers') === 1 &&
    property('retries') === 0 &&
    property('forbidOnly') === true &&
    property('fullyParallel') === false
      ? []
      : [
          diagnostic(
            'gate-performance-config',
            configFile,
            'Required worker/retry settings changed',
          ),
        ]),
  ]
}
