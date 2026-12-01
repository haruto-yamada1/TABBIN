/** CI契約の診断。CLIとテストの双方で同じ結果を利用する。 */
export type Diagnostic = {
  readonly code: string
  readonly path: string
  readonly message: string
}

export const diagnostic = (
  code: string,
  path: string,
  message: string,
): Diagnostic => ({ code, path, message })

export type ProjectShape = {
  readonly name: string
  readonly environment: string
  readonly include: readonly string[]
  readonly exclude: readonly string[]
}

export type CoverageShape = {
  readonly include: readonly string[]
  readonly exclude: readonly string[]
  readonly thresholds: Readonly<Record<string, unknown>>
}

export type CiConfig = {
  readonly projects: readonly ProjectShape[]
  readonly coverage: CoverageShape
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export const requireRecord = (
  value: unknown,
  label: string,
): Record<string, unknown> => {
  if (!isRecord(value)) {
    throw new Error(`${label} must be an object`)
  }
  return value
}

export const requireStringList = (value: unknown, label: string): string[] => {
  if (
    !Array.isArray(value) ||
    !value.every((entry: unknown) => typeof entry === 'string')
  ) {
    throw new Error(`${label} must be an array of strings`)
  }
  return value
}

export const requireString = (value: unknown, label: string): string => {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`${label} must be a nonempty string`)
  }
  return value
}
