import { matchesGlob } from 'node:path'

export { matchesGlob }

export const matchesAny = (
  file: string,
  patterns: readonly string[],
): boolean => patterns.some((pattern) => matchesGlob(file, pattern))
