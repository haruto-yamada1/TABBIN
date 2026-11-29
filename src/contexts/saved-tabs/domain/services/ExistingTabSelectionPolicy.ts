import { hasSameUrlIdentity } from '@/contexts/saved-tabs/domain/services/UrlIdentityPolicy'

/**
 * 既存タブ活性化の候補 (issue #1044)。infrastructure が incognito と
 * URL 不明タブを除外済みの状態で渡すことを前提とする。
 */
export type ExistingTabCandidate = {
  readonly id: number
  readonly windowId: number
  readonly url: string
  readonly active: boolean
  readonly isCurrentWindow: boolean
  readonly lastAccessed?: number
}

const compareCandidates = (
  left: ExistingTabCandidate,
  right: ExistingTabCandidate,
): number => {
  // 現在ウィンドウを最優先し、次にアクティブ、最近使用した順。
  // 最後はタブ ID の昇順で安定させる。
  if (left.isCurrentWindow !== right.isCurrentWindow) {
    return left.isCurrentWindow ? -1 : 1
  }
  if (left.active !== right.active) {
    return left.active ? -1 : 1
  }
  const lastAccessedDiff = (right.lastAccessed ?? 0) - (left.lastAccessed ?? 0)
  if (lastAccessedDiff !== 0) {
    return lastAccessedDiff
  }
  return left.id - right.id
}

/**
 * `targetUrl` と exact-url-v1 で一致する既存タブから、フォーカス先を
 * 1 件選ぶ。一致がなければ `null`。
 *
 * URL の部分一致・fragment/query を無視した一致は行わない
 * (`hasSameUrlIdentity` が文字列の完全一致で判定する)。
 * 無効な URL 文字列は一致なしとして扱う。
 */
export const selectExistingTabToFocus = (
  candidates: readonly ExistingTabCandidate[],
  targetUrl: string,
): ExistingTabCandidate | null => {
  try {
    // Validate that the target is a well-formed URL identity.
    hasSameUrlIdentity(targetUrl, targetUrl)
  } catch {
    return null
  }
  const matches = candidates.filter((candidate) => {
    try {
      return hasSameUrlIdentity(candidate.url, targetUrl)
    } catch {
      return false
    }
  })
  matches.sort(compareCandidates)
  return matches[0] ?? null
}
