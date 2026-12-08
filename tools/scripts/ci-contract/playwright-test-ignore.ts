import path from 'node:path'

import * as ts from '#typescript-parser'

export type PlaywrightTestIgnorePattern =
  | { readonly kind: 'glob'; readonly value: string }
  | { readonly kind: 'regexp'; readonly value: RegExp }

type ResolvedTestIgnore =
  | { readonly kind: 'pattern'; readonly pattern: PlaywrightTestIgnorePattern }
  | { readonly kind: 'array'; readonly patterns: PlaywrightTestIgnorePattern[] }

const unsupportedGlobCharacters = new Set([
  '{',
  '}',
  '[',
  ']',
  '!',
  '@',
  '+',
  '(',
  ')',
  '\\',
])
const maximumResolutionDepth = 20

const createRegexPattern = (
  pattern: string,
  flags: string,
): PlaywrightTestIgnorePattern | null => {
  try {
    return { kind: 'regexp', value: new RegExp(pattern, flags) }
  } catch {
    return null
  }
}

const createGlobPattern = (
  value: string,
): PlaywrightTestIgnorePattern | null => {
  for (const character of value) {
    if (unsupportedGlobCharacters.has(character)) {
      return null
    }
  }
  try {
    globMatches(value, '')
  } catch {
    return null
  }
  return { kind: 'glob', value }
}

const unwrapExpression = (expression: ts.Expression): ts.Expression | null => {
  if (ts.isParenthesizedExpression(expression)) {
    return expression.expression
  }
  if (ts.isAsExpression(expression)) {
    return expression.expression
  }
  if (ts.isSatisfiesExpression(expression)) {
    return expression.expression
  }
  if (ts.isNonNullExpression(expression)) {
    return expression.expression
  }
  return null
}

const resolveConstantString = (
  expression: ts.Expression,
  constants: ReadonlyMap<string, ts.Expression>,
  resolving: ReadonlySet<string>,
  depth: number,
): string | null => {
  if (depth > maximumResolutionDepth) {
    return null
  }
  const unwrapped = unwrapExpression(expression)
  if (unwrapped !== null) {
    return resolveConstantString(unwrapped, constants, resolving, depth + 1)
  }
  if (ts.isStringLiteralLike(expression)) {
    return expression.text
  }
  if (!ts.isIdentifier(expression)) {
    return null
  }
  const value = constants.get(expression.text)
  if (value === undefined || resolving.has(expression.text)) {
    return null
  }
  const nextResolving = new Set(resolving)
  nextResolving.add(expression.text)
  return resolveConstantString(value, constants, nextResolving, depth + 1)
}

const resolveRegexLiteral = (
  expression: ts.RegularExpressionLiteral,
): ResolvedTestIgnore | null => {
  const raw = expression.getText()
  const delimiter = raw.lastIndexOf('/')
  if (!raw.startsWith('/') || delimiter <= 0) {
    return null
  }
  const pattern = createRegexPattern(
    raw.slice(1, delimiter),
    raw.slice(delimiter + 1),
  )
  return pattern === null ? null : { kind: 'pattern', pattern }
}

const resolveArray = (
  expression: ts.ArrayLiteralExpression,
  constants: ReadonlyMap<string, ts.Expression>,
  resolving: ReadonlySet<string>,
  depth: number,
): ResolvedTestIgnore | null => {
  const patterns: PlaywrightTestIgnorePattern[] = []
  for (const element of expression.elements) {
    if (ts.isOmittedExpression(element)) {
      return null
    }
    if (ts.isSpreadElement(element)) {
      const spread = resolveIgnoreExpression(
        element.expression,
        constants,
        resolving,
        depth + 1,
      )
      if (spread?.kind !== 'array') {
        return null
      }
      patterns.push(...spread.patterns)
      continue
    }
    const value = resolveIgnoreExpression(
      element,
      constants,
      resolving,
      depth + 1,
    )
    if (value?.kind !== 'pattern') {
      return null
    }
    patterns.push(value.pattern)
  }
  return { kind: 'array', patterns }
}

const resolveIdentifier = (
  expression: ts.Identifier,
  constants: ReadonlyMap<string, ts.Expression>,
  resolving: ReadonlySet<string>,
  depth: number,
): ResolvedTestIgnore | null => {
  const value = constants.get(expression.text)
  if (value === undefined || resolving.has(expression.text)) {
    return null
  }
  const nextResolving = new Set(resolving)
  nextResolving.add(expression.text)
  return resolveIgnoreExpression(value, constants, nextResolving, depth + 1)
}

const resolveRegExpConstructor = (
  expression: ts.NewExpression,
  constants: ReadonlyMap<string, ts.Expression>,
  resolving: ReadonlySet<string>,
  depth: number,
): ResolvedTestIgnore | null => {
  if (
    !ts.isIdentifier(expression.expression) ||
    expression.expression.text !== 'RegExp'
  ) {
    return null
  }
  const args = expression.arguments ?? []
  if (args.length > 2) {
    return null
  }
  const patternArgument = args[0]
  const flagArgument = args[1]
  let pattern: string | null
  if (patternArgument === undefined) {
    pattern = args.length === 0 ? '' : null
  } else {
    pattern = resolveConstantString(
      patternArgument,
      constants,
      resolving,
      depth + 1,
    )
  }
  let flags: string | null
  if (flagArgument === undefined) {
    flags = ''
  } else {
    flags = resolveConstantString(flagArgument, constants, resolving, depth + 1)
  }
  if (pattern === null || flags === null) {
    return null
  }
  const resolved = createRegexPattern(pattern, flags)
  return resolved === null ? null : { kind: 'pattern', pattern: resolved }
}

const resolveIgnoreExpression = (
  expression: ts.Expression,
  constants: ReadonlyMap<string, ts.Expression>,
  resolving: ReadonlySet<string>,
  depth: number,
): ResolvedTestIgnore | null => {
  if (depth > maximumResolutionDepth) {
    return null
  }
  const unwrapped = unwrapExpression(expression)
  if (unwrapped !== null) {
    return resolveIgnoreExpression(unwrapped, constants, resolving, depth + 1)
  }
  if (ts.isStringLiteralLike(expression)) {
    const pattern = createGlobPattern(expression.text)
    return pattern === null ? null : { kind: 'pattern', pattern }
  }
  if (ts.isRegularExpressionLiteral(expression)) {
    return resolveRegexLiteral(expression)
  }
  if (ts.isArrayLiteralExpression(expression)) {
    return resolveArray(expression, constants, resolving, depth)
  }
  if (ts.isIdentifier(expression)) {
    return resolveIdentifier(expression, constants, resolving, depth)
  }
  if (ts.isNewExpression(expression)) {
    return resolveRegExpConstructor(expression, constants, resolving, depth)
  }
  return null
}

const collectTopLevelConstants = (
  source: ts.SourceFile,
): ReadonlyMap<string, ts.Expression> => {
  const constants = new Map<string, ts.Expression>()
  for (const statement of source.statements) {
    if (
      !ts.isVariableStatement(statement) ||
      (statement.declarationList.flags & ts.NodeFlags.Const) === 0
    ) {
      continue
    }
    for (const declaration of statement.declarationList.declarations) {
      if (
        ts.isIdentifier(declaration.name) &&
        declaration.initializer !== undefined
      ) {
        constants.set(declaration.name.text, declaration.initializer)
      }
    }
  }
  return constants
}

export const parseTestIgnore = (
  raw: string | undefined,
  source: string,
  file: string,
): readonly PlaywrightTestIgnorePattern[] | null => {
  if (raw === undefined) {
    return []
  }
  try {
    return ts.withSourceParser((parseSource) => {
      const sourceFile = parseSource(file, source)
      const expressionFile = parseSource(
        `${file}.test-ignore.ts`,
        `const testIgnore = ${raw};`,
      )
      const statement = expressionFile.statements[0]
      if (!statement || !ts.isVariableStatement(statement)) {
        return null
      }
      const initializer = statement.declarationList.declarations[0]?.initializer
      if (!initializer) {
        return null
      }
      const resolved = resolveIgnoreExpression(
        initializer,
        collectTopLevelConstants(sourceFile),
        new Set(),
        0,
      )
      if (resolved === null) {
        return null
      }
      return resolved.kind === 'array' ? resolved.patterns : [resolved.pattern]
    })
  } catch {
    return null
  }
}

/** glob syntax supported by the fixed-path contract: **, *, and ?. */
const globMatches = (glob: string, target: string): boolean => {
  let pattern = ''
  for (let i = 0; i < glob.length; i += 1) {
    const character = glob.charAt(i)
    if (character === '*' && glob.charAt(i + 1) === '*') {
      if (glob.charAt(i + 2) === '/') {
        pattern += '(?:.*/)?'
        i += 2
      } else {
        pattern += '.*'
        i += 1
      }
    } else if (character === '*') {
      pattern += '[^/]*'
    } else if (character === '?') {
      pattern += '[^/]'
    } else {
      pattern += [
        '.',
        '+',
        '^',
        '$',
        '{',
        '}',
        '(',
        ')',
        '|',
        '[',
        ']',
        '\\',
      ].includes(character)
        ? `\\${character}`
        : character
    }
  }
  return new RegExp(`^${pattern}$`).test(target)
}

export const testIgnoreExcludes = (
  patterns: readonly PlaywrightTestIgnorePattern[],
  target: string,
): boolean => {
  const candidates = [
    target,
    target.replace(/^e2e\//, ''),
    path.resolve(target),
  ]
  return patterns.some((pattern) =>
    candidates.some((candidate) => {
      if (pattern.kind === 'glob') {
        return globMatches(pattern.value, candidate)
      }
      pattern.value.lastIndex = 0
      return pattern.value.test(candidate)
    }),
  )
}
