import type { PersistenceV2Collection } from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'
import { HOSTLESS_DOMAIN_NAME } from '@/contexts/saved-tabs/domain/value-objects/DomainName'

/**
 * 空ドメインで保存済みのコレクションを、読み込み側が受け付ける形で投影する。
 *
 * 読み飛ばすと、domain コレクション全体を置き換える保存処理が、見えていない
 * グループと URL を消してしまう。そのため代替名を付けて一覧に残す (#1269)。
 */
export const projectHostlessDomainCollection = (
  collection: PersistenceV2Collection,
): PersistenceV2Collection =>
  collection.definition.type === 'domain' &&
  collection.definition.domain.trim() === ''
    ? {
        ...collection,
        definition: { domain: HOSTLESS_DOMAIN_NAME, type: 'domain' },
        name: collection.name.trim() || HOSTLESS_DOMAIN_NAME,
      }
    : collection

/** 投影で付けた代替名を保存内容へ残さないよう、書き込み前に元の値へ戻す。 */
export const restoreHostlessDomainCollection = (
  collection: PersistenceV2Collection,
): PersistenceV2Collection =>
  collection.definition.type === 'domain' &&
  collection.definition.domain === HOSTLESS_DOMAIN_NAME
    ? {
        ...collection,
        definition: { domain: '', type: 'domain' },
        name: collection.name === HOSTLESS_DOMAIN_NAME ? '' : collection.name,
      }
    : collection
