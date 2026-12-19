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
 *
 * 束縛はファイル全体ではなく参照位置のスコープで解決する。別関数で
 * 注入された同名引数は、その関数の外側のグローバル参照を隠さない。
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

/** 副作用ペアを持つ組み込みオブジェクト（分割代入でも検査する）。 */
const BUILTIN_SIDE_EFFECT_ROOTS: ReadonlySet<string> = new Set([
  'Date',
  'Math',
  'crypto',
])

const unwrap = (value: ts.Expression): ts.Expression => {
  let node = value
  while (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isSatisfiesExpression(node)
  ) {
    node = node.expression
  }
  return node
}

/** プロパティアクセスの連鎖を識別子 / 文字列リテラルの列へ平坦化する。 */
const flattenAccessChain = (
  expression: ts.Expression,
): readonly string[] | undefined => {
  const segments: string[] = []
  let current: ts.Expression = expression
  for (;;) {
    current = unwrap(current)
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
      ts.isStringLiteralLike(current.argumentExpression)
    ) {
      segments.unshift(current.argumentExpression.text)
      current = current.expression
      continue
    }
    return undefined
  }
}

const SUPPRESSION_PATTERN =
  /(?:oxlint|eslint)-disable(?:-next-line|-line)?|@ts-(?:ignore|expect-error|nocheck)/gu

/** ソース中のコメント文字列だけを AST のコメント範囲から取り出す。 */
const collectCommentTexts = (
  sourceFile: ts.SourceFile,
  source: string,
): readonly string[] => {
  const comments: string[] = []
  const seen = new Set<number>()
  const addRanges = (ranges: readonly ts.CommentRange[] | undefined): void => {
    for (const range of ranges ?? []) {
      if (seen.has(range.pos)) {
        continue
      }
      seen.add(range.pos)
      comments.push(source.slice(range.pos, range.end))
    }
  }
  const visit = (node: ts.Node): void => {
    addRanges(ts.getLeadingCommentRanges(source, node.getFullStart()))
    addRanges(ts.getTrailingCommentRanges(source, node.getEnd()))
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return comments
}

/**
 * 抑制コメントを数え、理由なしの件数も返す。文字列リテラル中の
 * トークンはコメントではないため数えない。
 */
const measureSuppressions = (
  sourceFile: ts.SourceFile,
  source: string,
): { total: number; withoutReason: number } => {
  let total = 0
  let withoutReason = 0
  for (const comment of collectCommentTexts(sourceFile, source)) {
    const matches = comment.match(SUPPRESSION_PATTERN)
    if (!matches) {
      continue
    }
    total += matches.length
    if (!comment.includes('--')) {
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
  readonly resolveValue: ts.ResolveValue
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

/** 型だけの import や ambient 宣言は、実行時の名前を隠さない。 */
const isErased = (declaration: ts.Node): boolean => {
  if ((declaration.flags & ts.NodeFlags.Ambient) !== 0) {
    return true
  }
  if (ts.isImportSpecifier(declaration) && declaration.isTypeOnly) {
    return true
  }
  if (ts.isImportEqualsDeclaration(declaration)) {
    return declaration.isTypeOnly
  }
  let clause = declaration
  if (ts.isImportSpecifier(declaration)) {
    clause = declaration.parent.parent
  } else if (ts.isNamespaceImport(declaration)) {
    clause = declaration.parent
  }
  return (
    ts.isImportClause(clause) &&
    clause.phaseModifier === ts.SyntaxKind.TypeKeyword
  )
}

/**
 * 仮引数の既定値は関数本体の外で評価される。TypeScript の名前解決で
 * 本体の関数宣言まで見えてしまう場合だけ、その外側で解決し直す。
 */
const resolveBinding = (
  context: ScanContext,
  name: string,
  location: ts.Node,
): ts.Node | undefined => {
  const declaration = context.resolveValue(name, location)
  if (!declaration || isErased(declaration)) {
    return undefined
  }
  if (ts.isFunctionDeclaration(declaration) && ts.isBlock(declaration.parent)) {
    const body = declaration.parent
    const owner = body.parent
    if (
      ts.isFunctionLike(owner) &&
      location.pos >= owner.pos &&
      location.end <= body.pos
    ) {
      return resolveBinding(context, name, owner.parent)
    }
  }
  return declaration
}

/**
 * ブロック・関数・catch・ループ等の束縛は現在の TypeScript snapshot で
 * 解決する。alias は使用箇所ではなく初期化子の位置で再解決し、閉包や
 * 同名の別スコープを混同しない。循環も変数名でなく宣言単位で判定する。
 */
const globalName = (
  context: ScanContext,
  name: string,
  location: ts.Node,
): string | undefined => {
  const seen = new Set<ts.Node>()
  let current = name
  let at = location
  for (;;) {
    const declaration = resolveBinding(context, current, at)
    if (!declaration) {
      return current
    }
    if (
      seen.has(declaration) ||
      !ts.isVariableDeclaration(declaration) ||
      !ts.isIdentifier(declaration.name) ||
      !declaration.initializer
    ) {
      return undefined
    }
    seen.add(declaration)
    const value = unwrap(declaration.initializer)
    if (!ts.isIdentifier(value)) {
      return undefined
    }
    current = value.text
    at = value
  }
}

const isGlobalRoot = (
  context: ScanContext,
  name: string,
  node: ts.Node,
): boolean => GLOBAL_ROOTS.has(globalName(context, name, node) ?? '')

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
  const object = globalName(context, root, node)
  if (!object) {
    return
  }
  if (GLOBAL_ROOTS.has(object)) {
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
  const kind = sideEffectPairKind(object, second)
  if (kind) {
    reportViolation(context, node, kind, chain.join('.'))
  }
}

/** module specifier が test fixture を指していれば境界違反として記録する。 */
const checkModuleSpecifier = (
  context: ScanContext,
  node: ts.Node,
  specifier: string,
): void => {
  // testing 配下の test 支援コード同士の import は境界違反ではない
  if (
    !context.path.includes('/testing/') &&
    isTestFixtureSpecifier(specifier)
  ) {
    reportViolation(context, node, 'test-fixture-import', specifier)
  }
}

/** 静的 import の境界検査。 */
const checkImportDeclaration = (
  context: ScanContext,
  node: ts.ImportDeclaration,
): void => {
  const specifier = ts.isStringLiteral(node.moduleSpecifier)
    ? node.moduleSpecifier.text
    : ''
  checkModuleSpecifier(context, node, specifier)
}

/** 再エクスポート（`export { x } from '...'`）の境界検査。 */
const checkExportDeclaration = (
  context: ScanContext,
  node: ts.ExportDeclaration,
): void => {
  if (node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
    checkModuleSpecifier(context, node, node.moduleSpecifier.text)
  }
}

/** 分割代入の要素が取得元として指すプロパティ名へ正規化する。 */
const destructuredPropertyName = (
  context: ScanContext,
  element: ts.BindingElement,
): string => {
  const propertyName = element.propertyName
  if (propertyName) {
    if (ts.isIdentifier(propertyName) || ts.isStringLiteral(propertyName)) {
      return propertyName.text
    }
    if (
      ts.isComputedPropertyName(propertyName) &&
      ts.isStringLiteral(propertyName.expression)
    ) {
      return propertyName.expression.text
    }
  }
  return element.name?.getText(context.sourceFile) ?? ''
}

/** 分割代入による迂回（`const { fetch } = globalThis` 等）を判定する。 */
const checkDestructuringBypass = (
  context: ScanContext,
  node: ts.VariableDeclaration,
): void => {
  if (
    !ts.isObjectBindingPattern(node.name) ||
    !node.initializer ||
    !ts.isIdentifier(node.initializer)
  ) {
    return
  }
  const rootName = globalName(context, node.initializer.text, node.initializer)
  if (!rootName) {
    return
  }
  if (GLOBAL_ROOTS.has(rootName)) {
    for (const element of node.name.elements) {
      const propertyName = destructuredPropertyName(context, element)
      if (RESTRICTED_GLOBAL_PROPERTIES.has(propertyName)) {
        reportViolation(
          context,
          element,
          'restricted-global-property',
          `${rootName}.${propertyName}`,
        )
      }
    }
    return
  }
  // 組み込みオブジェクトからの分割代入にも副作用ペア判定を適用する。
  if (BUILTIN_SIDE_EFFECT_ROOTS.has(rootName)) {
    for (const element of node.name.elements) {
      const propertyName = destructuredPropertyName(context, element)
      const kind = sideEffectPairKind(rootName, propertyName)
      if (kind) {
        reportViolation(context, element, kind, `${rootName}.${propertyName}`)
      }
    }
  }
}

/** `Reflect.get(globalThis, 'fetch')` 形式の迂回を判定する。 */
const checkReflectBypass = (
  context: ScanContext,
  node: ts.CallExpression,
): void => {
  // ドット記法と角括弧記法を同じチェーンへ正規化してから判定する。
  const callee = flattenAccessChain(node.expression)
  const [target, property] = node.arguments
  if (
    callee?.[0] !== undefined &&
    globalName(context, callee[0], node.expression) === 'Reflect' &&
    callee[1] === 'get' &&
    target &&
    property &&
    ts.isIdentifier(target) &&
    isGlobalRoot(context, target.text, target) &&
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
  // 動的 import の module specifier も境界検査の対象にする。
  if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
    const [specifierArgument] = node.arguments
    if (specifierArgument && ts.isStringLiteral(specifierArgument)) {
      checkModuleSpecifier(context, node, specifierArgument.text)
    }
    return
  }
  const expression = unwrap(node.expression)
  if (!ts.isIdentifier(expression)) {
    return
  }
  const calleeName = globalName(context, expression.text, expression)
  if (calleeName === 'fetch') {
    reportViolation(context, node, 'restricted-global-property', 'fetch()')
  }
  if (calleeName === 'eval') {
    reportViolation(context, node, 'dynamic-code', 'eval()')
  }
  if (calleeName === 'Date') {
    reportViolation(context, node, 'current-time', 'Date()')
  }
  if (calleeName === 'Function') {
    reportViolation(context, node, 'dynamic-code', 'Function()')
  }
}

/** `new` 式の純粋性違反を判定する。 */
const checkNewExpression = (
  context: ScanContext,
  node: ts.NewExpression,
): void => {
  const argumentCount = node.arguments?.length ?? 0
  const expression = unwrap(node.expression)
  if (ts.isIdentifier(expression)) {
    const constructorName = globalName(context, expression.text, expression)
    if (constructorName === 'Date' && argumentCount === 0) {
      reportViolation(context, node, 'current-time', 'new Date()')
    }
    if (constructorName === 'Function') {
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
    isGlobalRoot(context, chain[0] ?? '', node.expression) &&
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
    ('name' in parent &&
      parent.name === node &&
      !ts.isShorthandPropertyAssignment(parent)) ||
    // 束縛名とプロパティ名だけが非参照位置。初期化子は参照として扱う。
    (ts.isBindingElement(parent) && parent.propertyName === node) ||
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
    isNonReferencePosition(node) ||
    resolveBinding(context, node.text, node)
  ) {
    return
  }
  reportViolation(context, node, 'restricted-global-reference', node.text)
}

/** ノード種別ごとの checker 群（モジュール境界と as 式の計測）。 */
const runNodeChecks = (
  context: ScanContext,
  node: ts.Node,
  inType: boolean,
): void => {
  if (ts.isImportDeclaration(node)) {
    checkImportDeclaration(context, node)
  }
  if (ts.isExportDeclaration(node)) {
    checkExportDeclaration(context, node)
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
    checkBareGlobalReference(context, node, inType)
  }
}

/** AST を再帰走査し、各参照位置で checker を適用する。 */
const scanNode = (
  context: ScanContext,
  node: ts.Node,
  inType: boolean,
): void => {
  const nowInType = inType || ts.isTypeNode(node)
  runNodeChecks(context, node, nowInType)
  ts.forEachChild(node, (child) => {
    scanNode(context, child, nowInType)
  })
}

/** 1 ファイルを走査し、計測値を作る。 */
const analyzeOneSource = (
  parse: ts.SourceParser,
  violations: InnerLayerPurityViolation[],
  { path, source }: InnerLayerSource,
): InnerLayerFileMeasurement => {
  let assertionCount = 0
  const sourceFile = parse(path, source, (file, resolveValue) => {
    const context: ScanContext = {
      path,
      sourceFile: file,
      resolveValue,
      reportedPositions: new Set<number>(),
      violations,
      assertionCount: 0,
    }
    scanNode(context, file, false)
    assertionCount = context.assertionCount
  })
  const suppressions = measureSuppressions(sourceFile, source)
  const lines = source.split('\n').length
  return {
    path,
    lineCount: source.endsWith('\n') ? lines - 1 : lines,
    assertionCount,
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
