import type { PersistenceV2Collection } from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'
import { projectHostlessDomainCollection } from '@/contexts/saved-tabs/domain/services/HostlessDomainCollectionPolicy'
import { HOSTLESS_DOMAIN_NAME } from '@/contexts/saved-tabs/domain/value-objects/DomainName'

const isHostlessProjection = (collection: PersistenceV2Collection): boolean =>
  collection.definition.type === 'domain' &&
  collection.definition.domain === HOSTLESS_DOMAIN_NAME

/**
 * 投影で付けた代替名を保存内容へ残さないよう、書き込み前に元の値へ戻す。
 *
 * 代替名と同じ値が最初から保存されている場合もあるため、投影前の
 * コレクションと照合し、投影で置き換えた値だけを戻す。
 */
export const createHostlessDomainCollectionRestorer = (
  stored: readonly PersistenceV2Collection[],
): ((collection: PersistenceV2Collection) => PersistenceV2Collection) => {
  const storedById = new Map(
    stored.map((collection) => [collection.id, collection]),
  )
  return (collection) => {
    if (!isHostlessProjection(collection)) {
      return collection
    }
    const original = storedById.get(collection.id)
    if (!original) {
      // 削除の取り消しなど、投影前の値が保存内容に残っていない場合。
      return {
        ...collection,
        definition: { domain: '', type: 'domain' },
        name: collection.name === HOSTLESS_DOMAIN_NAME ? '' : collection.name,
      }
    }
    const projected = projectHostlessDomainCollection(original)
    return {
      ...collection,
      definition: original.definition,
      name:
        collection.name === projected.name ? original.name : collection.name,
    }
  }
}
