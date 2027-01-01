const normalizeExcludePatterns = (
  excludePatterns: readonly unknown[] | undefined,
): string[] =>
  (excludePatterns ?? []).reduce<string[]>((patterns, pattern) => {
    if (typeof pattern !== 'string') {
      return patterns
    }
    const normalizedPattern = pattern.trim()
    if (normalizedPattern) {
      patterns.push(normalizedPattern)
    }
    return patterns
  }, [])

const normalizeUrlCandidate = (
  url: string | null | undefined,
): string | null => {
  if (typeof url !== 'string') {
    return null
  }

  const normalizedUrl = url.trim()
  return normalizedUrl.length > 0 ? normalizedUrl : null
}

const NAVIGABLE_PROTOCOLS = new Set(['http:', 'https:'])

const toSafeSavedUrlHref = (url: string | null | undefined): string | null => {
  const normalizedUrl = normalizeUrlCandidate(url)
  if (!normalizedUrl) {
    return null
  }

  try {
    const parsedUrl = new URL(normalizedUrl)
    return NAVIGABLE_PROTOCOLS.has(parsedUrl.protocol) ? parsedUrl.href : null
  } catch {
    return null
  }
}

const isValidUrl = (url: string | null | undefined): boolean => {
  const normalizedUrl = normalizeUrlCandidate(url)
  if (!normalizedUrl) {
    return false
  }

  try {
    new URL(normalizedUrl)
    return true
  } catch {
    return false
  }
}

const isUrlExcludedByPatterns = (
  url: string | null | undefined,
  excludePatterns: readonly unknown[] | undefined,
): boolean => {
  const normalizedUrl = normalizeUrlCandidate(url)
  if (!normalizedUrl) {
    return false
  }

  const normalizedPatterns = normalizeExcludePatterns(excludePatterns)
  return normalizedPatterns.some((pattern) => normalizedUrl.includes(pattern))
}

const toSavableLinkUrl = (
  url: string | null | undefined,
  excludePatterns: readonly unknown[] | undefined,
): string | null => {
  const normalizedUrl = normalizeUrlCandidate(url)
  if (!normalizedUrl) {
    return null
  }

  try {
    const parsedUrl = new URL(normalizedUrl)
    if (
      !NAVIGABLE_PROTOCOLS.has(parsedUrl.protocol) ||
      parsedUrl.username ||
      parsedUrl.password ||
      isUrlExcludedByPatterns(normalizedUrl, excludePatterns)
    ) {
      return null
    }
    // Exact URL identity compares the trimmed source string, not href.
    return normalizedUrl
  } catch {
    return null
  }
}

/**
 * 保存後に一覧へ表示でき、TABBIN から開き直せる種類の URL かを判定する。
 *
 * - ドメインを持たない URL（`file:///`、`data:`、`blob:`、`view-source:`、
 *   `about:` など）は、ドメイン単位の一覧に置けない (#1269)。
 * - `file://server/...` はドメインを持つが、拡張機能からは許可なしに開けない。
 *
 * `chrome://` などドメインを持つほかのスキームの扱いは #1034 で決める。
 */
const isReopenableUrl = (url: string | null | undefined): boolean => {
  const normalizedUrl = normalizeUrlCandidate(url)
  if (!normalizedUrl) {
    return false
  }

  try {
    const { hostname, protocol } = new URL(normalizedUrl)
    return hostname !== '' && protocol !== 'file:'
  } catch {
    return false
  }
}

const isSavableUrl = (
  url: string | null | undefined,
  excludePatterns: readonly unknown[] | undefined,
): boolean =>
  isReopenableUrl(url) && !isUrlExcludedByPatterns(url, excludePatterns)

/**
 * 解釈できる URL を持ち、除外パターンに一致しない項目だけを返す。
 * 保存済みの記録にも使うため、開き直せるかどうかは判定しない。
 */
const filterItemsByExcludePatterns = <
  T extends { url?: string | null | undefined },
>(
  items: T[],
  excludePatterns: readonly unknown[] | undefined,
): T[] => {
  const normalizedPatterns = normalizeExcludePatterns(excludePatterns)
  return items.filter((item) => {
    const normalizedUrl = normalizeUrlCandidate(item.url)
    return (
      normalizedUrl !== null &&
      isValidUrl(normalizedUrl) &&
      !normalizedPatterns.some((pattern) => normalizedUrl.includes(pattern))
    )
  })
}

export {
  filterItemsByExcludePatterns,
  isReopenableUrl,
  isSavableUrl,
  isUrlExcludedByPatterns,
  isValidUrl,
  normalizeUrlCandidate,
  toSafeSavedUrlHref,
  toSavableLinkUrl,
}
