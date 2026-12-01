import * as ts from '#typescript-parser'

/**
 * 内層（domain / application）の純粋性スキャナ（Issue #1200）。
 *
 * Oxlint の `no-restricted-globals` / `no-restricted-properties` は
 * `globalThis.fetch` のような直接のプロパティ参照は検出できるが、
 * computed access（`globalThis['fetch']`）、alias 変数経由
 * （`const g = globalThis; g.fetch()`）、分割代入
 * （`const { fetch } = globalThis`）、`Reflect.get(globalThis, 'fetch')`
 * といった迂回は検出できない。本モジュールは TypeScript AST 上で
 * それらを含む技術依存・副作用 API の利用を検出し、architecture
 * テストから ratchet として使う。計測（assertion / suppression /
 * 行数）も同じ走査で返すことで、検査ロジックを 1 箇所に集約する。
 */

/** 走査対象の 1 ファイル分の入力。 */
export type InnerLayerSource = {
  /** repo ルートからの相対パス（POSIX 区切り）。 */
  readonly path: string
  /** ファイル内容。 */
  readonly source: string
}

/** 純粋性違反の種類。 */
export type InnerLayerPurityViolationKind =
  | 'restricted-global-reference'
  | 'restricted-global-property'
  | 'current-time'
  | 'random'
  | 'id-generation'
  | 'dynamic-code'
  | 'reflect-bypass'
  | 'test-fixture-import'

/** 検出した純粋性違反 1 件。 */
export type InnerLayerPurityViolation = {
  readonly path: string
  readonly line: number
  readonly kind: InnerLayerPurityViolationKind
  readonly detail: string
}

/** 1 ファイル分の計測結果。 */
export type InnerLayerFileMeasurement = {
  readonly path: string
  /** 物理行数（末尾の改行は数えない）。 */
  readonly lineCount: number
  /** `as const` を除く `as` 式の件数。 */
  readonly assertionCount: number
  /** oxlint / eslint disable と `@ts-*` 抑制コメントの件数。 */
  readonly suppressionCount: number
  /** 理由（`-- ...`）を伴わない抑制コメントの件数。 */
  readonly suppressionWithoutReasonCount: number
}

/** 走査結果一式。 */
export type InnerLayerAnalysis = {
  readonly violations: readonly InnerLayerPurityViolation[]
  readonly files: readonly InnerLayerFileMeasurement[]
}

/** グローバルオブジェクトとして扱う識別子。 */
const GLOBAL_ROOTS: ReadonlySet<string> = new Set([
  'globalThis',
  'window',
  'self',
])

/** グローバルオブジェクト経由で触ると技術依存になるプロパティ。 */
const RESTRICTED_GLOBAL_PROPERTIES: ReadonlySet<string> = new Set([
  'fetch',
  'chrome',
  'browser',
  'localStorage',
  'sessionStorage',
  'indexedDB',
  'document',
  'navigator',
  'eval',
  'Function',
  'Date',
  'crypto',
])

/** 裸の参照自体を禁止するグローバル（ローカル束縛がある場合は除く）。 */
const RESTRICTED_BARE_GLOBALS: ReadonlySet<string> = new Set([
  'chrome',
  'browser',
  'localStorage',
  'sessionStorage',
  'indexedDB',
  'document',
  'fetch',
  'eval',
])

/** プロパティアクセスの連鎖を識別子 / 文字列リテラルの列へ平坦化する。 */
const flattenAccessChain = (
  expression: ts.Expression,
): readonly string[] | undefined => {
  const segments: string[] = []
  let current: ts.Expression = expression
  for (;;) {
    if (ts.isIdentifier(current)) {
      segments.unshift(current.text)
      return segments
    }
    if (ts.isPropertyAccessExpression(current)) {
      segments.unshift(current.name.text)
      current = current.expression
      continue
    }
    if (
      ts.isElementAccessExpression(current) &&
      ts.isStringLiteral(current.argumentExpression)
    ) {
      segments.unshift(current.argumentExpression.text)
      current = current.expression
      continue
    }
    return undefined
  }
}

/** ファイル内で束縛されている名前（import / 変数 / 関数 / 引数）を集める。 */
const collectBoundNames = (sourceFile: ts.SourceFile): ReadonlySet<string> => {
  const names = new Set<string>()
  const collectBinding = (name: ts.BindingName): void => {
    if (ts.isIdentifier(name)) {
      names.add(name.text)
      return
    }
    for (const element of name.elements) {
      if (
        (ts.isBindingElement(element) || ts.isArrayBindingElement(element)) &&
        element.name
      ) {
        collectBinding(element.name)
      }
    }
  }
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) || ts.isParameterDeclaration(node)) {
      collectBinding(node.name)
    }
    if (
      (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) &&
      node.name
    ) {
      names.add(node.name.text)
    }
    if (ts.isImportSpecifier(node) || ts.isNamespaceImport(node)) {
      names.add(node.name.text)
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return names
}

/** グローバルオブジェクトの alias 変数名を集める。 */
const collectGlobalAliases = (
  sourceFile: ts.SourceFile,
): ReadonlySet<string> => {
  const aliases = new Set<string>()
  const visit = (node: ts.Node): void => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      ts.isIdentifier(node.initializer) &&
      GLOBAL_ROOTS.has(node.initializer.text)
    ) {
      aliases.add(node.name.text)
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return aliases
}

const SUPPRESSION_PATTERN =
  /(?:oxlint|eslint)-disable(?:-next-line|-line)?|@ts-(?:ignore|expect-error|nocheck)/gu

/** 抑制コメントを数え、理由なしの件数も返す。 */
const measureSuppressions = (
  source: string,
): { total: number; withoutReason: number } => {
  let total = 0
  let withoutReason = 0
  for (const line of source.split('\n')) {
    const matches = line.match(SUPPRESSION_PATTERN)
    if (!matches) {
      continue
    }
    total += matches.length
    if (!line.includes('--')) {
      withoutReason += matches.length
    }
  }
  return { total, withoutReason }
}

/** production ファイルから test / fixture への import かを判定する。 */
const isTestFixtureSpecifier = (specifier: string): boolean =>
  specifier.includes('/testing/') ||
  specifier.includes('/test/') ||
  specifier.endsWith('.test') ||
  specifier.includes('.test.') ||
  specifier === '@/test' ||
  specifier.startsWith('@/test/')

/**
 * 内層ソース群を走査し、純粋性違反と計測値を返す。
 *
 * 許可するもの: `new Date(値)` / `Date.parse` 等の純粋変換、注入された
 * port 経由の副作用、ローカル変数として束縛された同名識別子、型位置
 * のみの参照。禁止するもの: 現在時刻・乱数・ID 生成・fetch・storage・
 * ブラウザ API の直接利用と、その globalThis / window / alias /
 * computed access / Reflect 経由の迂回。
 */
/** 1 ファイル分の走査で共有する状態。 */
type ScanContext = {
  readonly path: string
  readonly sourceFile: ts.SourceFile
  readonly boundNames: ReadonlySet<string>
  readonly globalAliases: ReadonlySet<string>
  readonly reportedPositions: Set<number>
  readonly violations: InnerLayerPurityViolation[]
  assertionCount: number
}

/** 違反を記録する（同一位置の重複は抑える）。 */
const reportViolation = (
  context: ScanContext,
  node: ts.Node,
  kind: InnerLayerPurityViolationKind,
  detail: string,
): void => {
  const position = node.getStart(context.sourceFile)
  if (context.reportedPositions.has(position)) {
    return
  }
  context.reportedPositions.add(position)
  context.violations.push({
    path: context.path,
    line: context.sourceFile.getLineAndCharacterOfPosition(position).line + 1,
    kind,
    detail,
  })
}

/** グローバルオブジェクト（alias 含む）かどうか。 */
const isGlobalRootName = (context: ScanContext, name: string): boolean =>
  GLOBAL_ROOTS.has(name) || context.globalAliases.has(name)

/** `Date.now` / `Math.random` / `crypto.randomUUID` の副作用ペア判定。 */
const sideEffectPairKind = (
  object: string | undefined,
  property: string | undefined,
): InnerLayerPurityViolationKind | undefined => {
  if (object === 'Date' && property === 'now') {
    return 'current-time'
  }
  if (object === 'Math' && property === 'random') {
    return 'random'
  }
  if (object === 'crypto' && property === 'randomUUID') {
    return 'id-generation'
  }
  return undefined
}

/** プロパティアクセス連鎖の純粋性違反を判定する。 */
const checkAccessChain = (
  context: ScanContext,
  node: ts.Node,
  chain: readonly string[],
): void => {
  const [root, second, third] = chain
  if (root === undefined || second === undefined) {
    return
  }
  if (isGlobalRootName(context, root)) {
    if (RESTRICTED_GLOBAL_PROPERTIES.has(second)) {
      reportViolation(
        context,
        node,
        'restricted-global-property',
        chain.join('.'),
      )
      return
    }
    const kind = sideEffectPairKind(second, third)
    if (kind) {
      reportViolation(context, node, kind, chain.join('.'))
    }
    return
  }
  const kind = sideEffectPairKind(root, second)
  if (kind) {
    reportViolation(context, node, kind, chain.join('.'))
  }
}

/** production から test fixture への import を判定する。 */
const checkImportDeclaration = (
  context: ScanContext,
  node: ts.ImportDeclaration,
): void => {
  const specifier = ts.isStringLiteral(node.moduleSpecifier)
    ? node.moduleSpecifier.text
    : ''
  // testing 配下の test 支援コード同士の import は境界違反ではない
  if (
    !context.path.includes('/testing/') &&
    isTestFixtureSpecifier(specifier)
  ) {
    reportViolation(context, node, 'test-fixture-import', specifier)
  }
}

/** 分割代入による迂回（`const { fetch } = globalThis`）を判定する。 */
const checkDestructuringBypass = (
  context: ScanContext,
  node: ts.VariableDeclaration,
): void => {
  if (
    !ts.isObjectBindingPattern(node.name) ||
    !node.initializer ||
    !ts.isIdentifier(node.initializer) ||
    !isGlobalRootName(context, node.initializer.text)
  ) {
    return
  }
  for (const element of node.name.elements) {
    const propertyName =
      element.propertyName && ts.isIdentifier(element.propertyName)
        ? element.propertyName.text
        : (element.name?.getText(context.sourceFile) ?? '')
    if (RESTRICTED_GLOBAL_PROPERTIES.has(propertyName)) {
      reportViolation(
        context,
        element,
        'restricted-global-property',
        `${node.initializer.text}.${propertyName}`,
      )
    }
  }
}

/** `Reflect.get(globalThis, 'fetch')` 形式の迂回を判定する。 */
const checkReflectBypass = (
  context: ScanContext,
  node: ts.CallExpression,
): void => {
  if (!ts.isPropertyAccessExpression(node.expression)) {
    return
  }
  const callee = flattenAccessChain(node.expression)
  const [target, property] = node.arguments
  if (
    callee?.[0] === 'Reflect' &&
    callee[1] === 'get' &&
    target &&
    property &&
    ts.isIdentifier(target) &&
    isGlobalRootName(context, target.text) &&
    ts.isStringLiteral(property) &&
    RESTRICTED_GLOBAL_PROPERTIES.has(property.text)
  ) {
    reportViolation(
      context,
      node,
      'reflect-bypass',
      `Reflect.get(${target.text}, '${property.text}')`,
    )
  }
}

/** 関数呼び出しの純粋性違反を判定する。 */
const checkCallExpression = (
  context: ScanContext,
  node: ts.CallExpression,
): void => {
  checkReflectBypass(context, node)
  if (!ts.isIdentifier(node.expression)) {
    return
  }
  if (node.expression.text === 'fetch' && !context.boundNames.has('fetch')) {
    reportViolation(context, node, 'restricted-global-property', 'fetch()')
  }
  if (node.expression.text === 'eval' && !context.boundNames.has('eval')) {
    reportViolation(context, node, 'dynamic-code', 'eval()')
  }
}

/** `new` 式の純粋性違反を判定する。 */
const checkNewExpression = (
  context: ScanContext,
  node: ts.NewExpression,
): void => {
  const argumentCount = node.arguments?.length ?? 0
  if (ts.isIdentifier(node.expression)) {
    if (node.expression.text === 'Date' && argumentCount === 0) {
      reportViolation(context, node, 'current-time', 'new Date()')
    }
    if (
      node.expression.text === 'Function' &&
      !context.boundNames.has('Function')
    ) {
      reportViolation(context, node, 'dynamic-code', 'new Function()')
    }
    return
  }
  const chain = ts.isPropertyAccessExpression(node.expression)
    ? flattenAccessChain(node.expression)
    : undefined
  if (
    chain?.length === 2 &&
    chain[1] === 'Date' &&
    isGlobalRootName(context, chain[0] ?? '') &&
    argumentCount === 0
  ) {
    reportViolation(context, node, 'current-time', 'new (globalThis.Date)()')
  }
}

/** 識別子がプロパティ名など「参照ではない」位置にあるか。 */
const isNonReferencePosition = (node: ts.Identifier): boolean => {
  const parent = node.parent
  return (
    (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
    (ts.isPropertyAssignment(parent) && parent.name === node) ||
    (ts.isPropertySignature(parent) && parent.name === node) ||
    ts.isBindingElement(parent) ||
    ts.isVariableDeclaration(parent) ||
    ts.isImportSpecifier(parent) ||
    ts.isExportSpecifier(parent) ||
    (ts.isLabeledStatement(parent) && parent.label === node)
  )
}

/** 裸のグローバル参照を判定する（プロパティ名・束縛名・型位置は除く）。 */
const checkBareGlobalReference = (
  context: ScanContext,
  node: ts.Identifier,
  inType: boolean,
): void => {
  if (
    inType ||
    !RESTRICTED_BARE_GLOBALS.has(node.text) ||
    context.boundNames.has(node.text) ||
    isNonReferencePosition(node)
  ) {
    return
  }
  reportViolation(context, node, 'restricted-global-reference', node.text)
}

/** AST を再帰走査し、各ノード種別の checker を適用する。 */
const scanNode = (
  context: ScanContext,
  node: ts.Node,
  inType: boolean,
): void => {
  const nowInType = inType || ts.isTypeNode(node)
  if (ts.isImportDeclaration(node)) {
    checkImportDeclaration(context, node)
  }
  if (ts.isAsExpression(node)) {
    const isConstAssertion =
      ts.isTypeReferenceNode(node.type) &&
      node.type.typeName.getText(context.sourceFile) === 'const'
    if (!isConstAssertion) {
      context.assertionCount += 1
    }
  }
  if (ts.isVariableDeclaration(node)) {
    checkDestructuringBypass(context, node)
  }
  if (
    ts.isPropertyAccessExpression(node) ||
    ts.isElementAccessExpression(node)
  ) {
    const chain = flattenAccessChain(node)
    if (chain) {
      checkAccessChain(context, node, chain)
    }
  }
  if (ts.isCallExpression(node)) {
    checkCallExpression(context, node)
  }
  if (ts.isNewExpression(node)) {
    checkNewExpression(context, node)
  }
  if (ts.isIdentifier(node)) {
    checkBareGlobalReference(context, node, nowInType)
  }
  ts.forEachChild(node, (child) => {
    scanNode(context, child, nowInType)
  })
}

/** 1 ファイルを走査し、計測値を作る。 */
const analyzeOneSource = (
  parse: (fileName: string, source: string) => ts.SourceFile,
  violations: InnerLayerPurityViolation[],
  { path, source }: InnerLayerSource,
): InnerLayerFileMeasurement => {
  const sourceFile = parse(path, source)
  const context: ScanContext = {
    path,
    sourceFile,
    boundNames: collectBoundNames(sourceFile),
    globalAliases: collectGlobalAliases(sourceFile),
    reportedPositions: new Set<number>(),
    violations,
    assertionCount: 0,
  }
  scanNode(context, sourceFile, false)
  const suppressions = measureSuppressions(source)
  const lines = source.split('\n').length
  return {
    path,
    lineCount: source.endsWith('\n') ? lines - 1 : lines,
    assertionCount: context.assertionCount,
    suppressionCount: suppressions.total,
    suppressionWithoutReasonCount: suppressions.withoutReason,
  }
}

export const analyzeInnerLayerSources = (
  sources: readonly InnerLayerSource[],
): InnerLayerAnalysis => {
  const violations: InnerLayerPurityViolation[] = []
  const files = ts.withSourceParser((parse) =>
    sources.map((source) => analyzeOneSource(parse, violations, source)),
  )
  return { violations, files }
}
