import ts from 'typescript'

import { diagnostic, isRecord } from './types.ts'
import type { Diagnostic } from './types.ts'

const approvedWork: Readonly<Record<string, Readonly<Record<string, Readonly<Record<string, number | 'size'>>>>>> = {
  "initial": {
    "domain": {
      "readonlyTransactions": 12,
      "sessionCalls": 12,
      "pageQueries": 2,
      "pendingOperations": 0
    },
    "custom": {
      "readonlyTransactions": 37,
      "sessionCalls": 37,
      "pageQueries": 2,
      "pendingOperations": 0
    }
  },
  "search": {
    "domain": {
      "readonlyTransactions": 1
    },
    "custom": {
      "readonlyTransactions": 6
    }
  },
  "category-switch": {
    "domain": {
      "readonlyTransactions": 0,
      "sessionCalls": 0,
      "pageQueries": 0,
      "pendingOperations": 0
    },
    "custom": {
      "readonlyTransactions": 0,
      "sessionCalls": 0,
      "pageQueries": 0,
      "pendingOperations": 0
    }
  },
  "bulk-open": {
    "backgroundTabs": {
      "peakPendingCreates": 5,
      "createdTabs": "size",
      "opened": "size",
      "failed": 0,
      "remaining": "size",
      "pendingOperations": 0
    }
  }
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
  const environment = baseline.environment
  if (
    baseline.schemaVersion !== 1 ||
    baseline.repeatCount !== 3 ||
    baseline.sampleCount !== 42 ||
    typeof baseline.sourceRevision !== 'string' ||
    !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/iu.test(baseline.sourceRevision) ||
    !isRecord(environment) ||
    !['platform', 'browserVersion', 'nodeVersion', 'bunVersion'].every((key) =>
      typeof environment[key] === 'string' && environment[key].trim().length > 0,
    ) ||
    !Array.isArray(baseline.failures) ||
    baseline.failures.length !== 0
  ) {
    issues.push(fail('Invalid baseline envelope'))
  }
  for (const entry of baseline.cases as unknown[]) {
    if (!isRecord(entry) || typeof entry.id !== 'string') {
      issues.push(fail('Invalid performance case'))
      continue
    }
    if (seen.has(entry.id) || !requiredIds.includes(entry.id)) {
      issues.push(fail('Duplicate or unknown case: ' + entry.id))
    }
    seen.add(entry.id)
    const [scenario, size, mode] = entry.id.split('/')
    if (
      entry.scenario !== scenario ||
      entry.size !== Number(size) ||
      entry.mode !== mode ||
      entry.count !== 3
    ) {
      issues.push(fail('Invalid case dimensions or repeats: ' + entry.id))
    }
    if (!validBaselineObservation(entry, scenario, mode, Number(size))) {
      issues.push(fail('Invalid work or duration evidence: ' + entry.id))
    }
  }
  for (const id of requiredIds) {
    if (!seen.has(id)) {
      issues.push(fail('Missing required case: ' + id))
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
  if (!limits || !isRecord(work) || !isRecord(duration) ||
    !nonnegative(duration.median) || !nonnegative(duration.p95) ||
    duration.median > duration.p95 ||
    !Object.values(work).every((value) => nonnegative(value) && Number.isSafeInteger(value))) {
    return false
  }
  return Object.entries(limits).every(([key, limit]) => {
    const actual = work[key]
    const expected = limit === 'size' ? size : limit
    return nonnegative(actual) &&
      (scenario === 'bulk-open' && key !== 'peakPendingCreates'
        ? actual === expected : actual <= expected)
  })
}

// 実行コードを評価せず、TS ASTから承認済み定数の変更を検査する。
// report.tsの静的宣言を対象とし、式の任意実行や文字列検索では代替しない。
const parse = (file: string, source: string): ts.SourceFile =>
  ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)

const declaration = (source: ts.SourceFile, name: string): ts.Expression | undefined => {
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue
    for (const entry of statement.declarationList.declarations) {
      if (ts.isIdentifier(entry.name) && entry.name.text === name) return entry.initializer
    }
  }
  return undefined
}

const literal = (node: ts.Expression | undefined, source: ts.SourceFile, depth = 0): unknown => {
  if (!node || depth > 12) return undefined
  if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node)) {
    return literal(node.expression, source, depth + 1)
  }
  if (ts.isStringLiteral(node)) return node.text
  if (ts.isNumericLiteral(node)) return Number(node.text)
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false
  if (ts.isIdentifier(node)) return literal(declaration(source, node.text), source, depth + 1)
  if (!ts.isObjectLiteralExpression(node)) return undefined
  const pairs: [string, unknown][] = []
  for (const property of node.properties) {
    if (!ts.isPropertyAssignment(property) ||
      !(ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))) return undefined
    pairs.push([property.name.text, literal(property.initializer, source, depth + 1)])
  }
  return new Set(pairs.map(([key]) => key)).size === pairs.length
    ? Object.fromEntries(pairs) : undefined
}

const sameValue = (left: unknown, right: unknown): boolean => {
  if (left === right) return true
  if (!isRecord(left) || !isRecord(right)) return false
  return Object.keys(left).length === Object.keys(right).length &&
    Object.entries(right).every(([key, value]) => Object.hasOwn(left, key) && sameValue(left[key], value))
}

/** Work 上限とPlaywright設定の弱体化を独立CLIで拒否する。 */
export const validatePerformanceSources = (
  report: string,
  config: string,
): Diagnostic[] => {
  const reportFile = 'tools/performance-budget/report.ts'
  const reportAst = parse(reportFile, report)
  const work = literal(declaration(reportAst, 'WORK_BUDGETS'), reportAst)
  const configFile = 'playwright.budget.config.ts'
  const configAst = parse(configFile, config)
  const exported = configAst.statements.find(ts.isExportAssignment)
  const call = exported?.expression
  const argument = call && ts.isCallExpression(call) ? call.arguments[0] : undefined
  const properties = argument && ts.isObjectLiteralExpression(argument)
    ? argument.properties : []
  const property = (key: string): unknown => {
    const matches = properties.filter((item) =>
      ts.isPropertyAssignment(item) && ts.isIdentifier(item.name) && item.name.text === key,
    )
    const item = matches[0]
    return matches.length === 1 && item && ts.isPropertyAssignment(item)
      ? literal(item.initializer, configAst) : undefined
  }
  return [
    ...(sameValue(work, approvedWork) ? [] : [
      diagnostic('gate-performance-work', reportFile, 'Approved work limits changed'),
    ]),
    ...(property('workers') === 1 && property('retries') === 0 &&
      property('forbidOnly') === true && property('fullyParallel') === false
      ? [] : [diagnostic('gate-performance-config', configFile, 'Required worker/retry settings changed')]),
  ]
}
