import type { OpenSavedUrlCommand } from '@/contexts/saved-tabs/application/commands/OpenSavedUrlCommand'
import type { OpenedUrlsRestoreSnapshot } from '@/contexts/saved-tabs/application/commands/RestoreOpenedUrlsSnapshotCommand'
import type { OpenedUrlDto } from '@/contexts/saved-tabs/application/dto/OpenedUrlDto'
import { UrlOpeningPostProcessingError } from '@/contexts/saved-tabs/application/errors/UrlOpeningPostProcessingError'
import {
  toSavedTabsCustomProjectDto,
  toSavedTabsTabGroupDto,
  toSavedTabsUrlRecordDto,
} from '@/contexts/saved-tabs/application/mappers/SavedTabsPresentationMapper'
import type { BrowserTabPort } from '@/contexts/saved-tabs/application/ports/BrowserTabPort'
import type { ExistingTabActivationPort } from '@/contexts/saved-tabs/application/ports/ExistingTabActivationPort'
import type { UrlRecord } from '@/contexts/saved-tabs/domain/entities/UrlRecord'
import { SavedTabsDomainError } from '@/contexts/saved-tabs/domain/errors/SavedTabsDomainError'
import type { CustomProjectRepository } from '@/contexts/saved-tabs/domain/repositories/CustomProjectRepository'
import type { TabGroupRepository } from '@/contexts/saved-tabs/domain/repositories/TabGroupRepository'
import type { UrlRecordRepository } from '@/contexts/saved-tabs/domain/repositories/UrlRecordRepository'
import type { UserSettingsRepository } from '@/contexts/saved-tabs/domain/repositories/UserSettingsRepository'
import { selectExistingTabToFocus } from '@/contexts/saved-tabs/domain/services/ExistingTabSelectionPolicy'
import {
  decideUrlRecordIdsToRemoveAfterOpen,
  removeUrlRecordIdsFromTabGroups,
} from '@/contexts/saved-tabs/domain/services/OpenedUrlRemovalPolicy'
import { filterUnreferencedUrlRecords } from '@/contexts/saved-tabs/domain/services/UrlReferenceService'
import { createUrlRecordId } from '@/contexts/saved-tabs/domain/value-objects/UrlRecordId'

/**
 * `OpenSavedUrlUseCase` が依存する repository / port 群。
 */
export type OpenSavedUrlUseCaseDeps = {
  readonly tabGroupRepository: TabGroupRepository
  readonly urlRecordRepository: UrlRecordRepository
  readonly customProjectRepository: CustomProjectRepository
  readonly userSettingsRepository: UserSettingsRepository
  readonly browserTabPort: BrowserTabPort
  /**
   * 既存タブへの移動 (issue #1044) 用 port。未注入の環境では
   * 従来どおり常に新規タブを開く。
   */
  readonly existingTabActivationPort?: ExistingTabActivationPort
}

/**
 * `OpenSavedUrlUseCase` の関数型。
 */
export type OpenSavedUrlUseCase = (
  command: OpenSavedUrlCommand,
) => Promise<OpenedUrlDto>

/**
 * `OpenSavedUrlUseCase` を生成する。
 *
 * 責務:
 * 1. 対象 `UrlRecord` を取得する。見つからなければ `SavedTabsDomainError` を投げる。
 * 2. `BrowserTabPort.open` で URL を開く。
 * 3. `decideUrlRecordIdsToRemoveAfterOpen` で削除対象 ID を判定する。
 * 4. 削除対象が含まれていれば、関連する `TabGroup` / `CustomProject` の
 *    `urlIds` から該当 ID を取り除く。`UrlRecord` 自体も、削除後に
 *    どこからも参照されなくなれば `UrlRecordRepository.removeByIds` で削除する。
 * 5. Undo 用 snapshot を `OpenedUrlDto` にまとめて返す。
 *
 * 設定 OFF（`removeTabAfterOpen=false` かつ `removeTabAfterExternalDrop=false`）
 * のときは副作用を実行せず、`removedUrlRecordId: null` /
 * `snapshot: null` の DTO を返す。
 */
export const createOpenSavedUrlUseCase = (
  deps: OpenSavedUrlUseCaseDeps,
): OpenSavedUrlUseCase => {
  return async (command) => {
    const urlRecordId = createUrlRecordId(command.urlRecordId)
    const [urlRecord, allTabGroups, allCustomProjects, settings] =
      await Promise.all([
        deps.urlRecordRepository.findById(urlRecordId),
        deps.tabGroupRepository.findAll(),
        deps.customProjectRepository.findAll(),
        deps.userSettingsRepository.findAll(),
      ])
    if (!urlRecord) {
      throw new SavedTabsDomainError(
        '対象 UrlRecord が見つかりません',
        'URL_RECORD_NOT_FOUND',
      )
    }

    // issue #1044: 設定 ON かつ通常クリックのときだけ、同一 URL の
    // 既存タブへの移動を試みる。既存タブのフォーカスでは保存リスト
    // から削除しないため、成功したら削除処理を一切行わずに返す。
    if (
      await tryFocusExistingTab({
        enabled:
          command.origin === 'click' && settings.focusExistingOpenTab,
        port: deps.existingTabActivationPort,
        url: urlRecord.url,
      })
    ) {
      return {
        openedUrl: urlRecord.url,
        outcome: 'focusedExistingTab',
        removedUrlRecord: null,
        removedUrlRecordId: null,
        snapshot: null,
      }
    }

    const opened = await deps.browserTabPort.open({ url: urlRecord.url })

    try {
      const idsToRemove = decideIdsToRemoveAfterOpen({
        command,
        settings,
        urlRecord,
      })
      if (idsToRemove.size === 0) {
        return {
          openedUrl: opened.url,
          outcome: 'openedNewTab',
          removedUrlRecord: null,
          removedUrlRecordId: null,
          snapshot: null,
        }
      }

      const previousTabGroups = allTabGroups
      const previousCustomProjects = allCustomProjects
      const previousUrlRecord = urlRecord

      const updatedTabGroups = removeUrlRecordIdsFromTabGroups({
        tabGroups: allTabGroups,
        urlRecordIdsToRemove: idsToRemove,
      })
      // CustomProject は空になっても削除せず保持する。
      // ユーザーがあとから手動で整理できるようにするため、副作用は最小化する。
      const updatedCustomProjects = previousCustomProjects.map((project) => {
        const remaining = project.memberships.filter(
          ({ urlId }) => !idsToRemove.has(urlId),
        )
        if (remaining.length === project.memberships.length) {
          return project
        }
        return { ...project, memberships: remaining }
      })

      const urlRecordIdsToDelete = new Set(
        filterUnreferencedUrlRecords({
          customProjects: updatedCustomProjects,
          tabGroups: updatedTabGroups,
          urlRecords: [urlRecord],
        }).map(({ id }) => id),
      )

      if (updatedTabGroups.length !== previousTabGroups.length) {
        await deps.tabGroupRepository.saveAll(updatedTabGroups)
      } else {
        // length が同じでも、グループ内の urlIds が変わった場合は
        // saveAll で書き戻す必要がある。`removeUrlRecordIdsFromTabGroups` は
        // 変更があったグループだけ新しい object を返すので reference 比較で
        // 検出できる。
        const hasTabGroupContentChanged = updatedTabGroups.some(
          (group, index) => group !== previousTabGroups[index],
        )
        if (hasTabGroupContentChanged) {
          await deps.tabGroupRepository.saveAll(updatedTabGroups)
        }
      }
      const hasCustomProjectChanged = updatedCustomProjects.some(
        (project, index) => project !== previousCustomProjects[index],
      )
      if (hasCustomProjectChanged) {
        await deps.customProjectRepository.saveAll(updatedCustomProjects)
      }
      if (urlRecordIdsToDelete.size > 0) {
        await deps.urlRecordRepository.removeByIds(
          Array.from(urlRecordIdsToDelete),
        )
      }

      const removedId = urlRecordIdsToDelete.has(urlRecord.id)
        ? urlRecord.id
        : null
      const removedRecord: typeof urlRecord | null =
        removedId !== null ? previousUrlRecord : null

      const snapshot: OpenedUrlsRestoreSnapshot = {
        customProjects: previousCustomProjects.map(toSavedTabsCustomProjectDto),
        savedTabs: previousTabGroups.map(toSavedTabsTabGroupDto),
        urlRecords: removedRecord
          ? [toSavedTabsUrlRecordDto(previousUrlRecord)]
          : [],
      }

      return {
        openedUrl: opened.url,
        outcome: 'openedNewTab',
        removedUrlRecord: removedRecord
          ? toSavedTabsUrlRecordDto(removedRecord)
          : null,
        removedUrlRecordId: removedId,
        snapshot,
      }
    } catch {
      throw new UrlOpeningPostProcessingError([opened.url])
    }
  }
}

/**
 * 開いた URL に対して削除ポリシーを評価する。presentation 側の opt-out
 * だけでは削除できず、repository で再取得した設定も ON が必要。
 */
const decideIdsToRemoveAfterOpen = (input: {
  readonly command: OpenSavedUrlCommand
  readonly settings: Awaited<ReturnType<UserSettingsRepository['findAll']>>
  readonly urlRecord: UrlRecord
}): ReturnType<typeof decideUrlRecordIdsToRemoveAfterOpen> => {
  const { command, settings, urlRecord } = input
  return decideUrlRecordIdsToRemoveAfterOpen({
    openedUrls: [
      {
        ...(urlRecord.isFavorite === undefined
          ? {}
          : { isFavorite: urlRecord.isFavorite }),
        origin: command.origin,
        urlRecordId: urlRecord.id,
      },
    ],
    settings: {
      protectFavoriteFromAutoRemoval: settings.protectFavoriteFromAutoRemoval,
      removeTabAfterOpen:
        command.settings.removeTabAfterOpen && settings.removeTabAfterOpen,
      removeTabAfterExternalDrop:
        command.settings.removeTabAfterExternalDrop &&
        settings.removeTabAfterExternalDrop,
    },
  })
}

/**
 * 既存タブへの移動を試みる。候補の取得に失敗した場合や、活性化直前の
 * 再確認で一致しなかった場合は `false` を返し、呼び出し側が通常の
 * 新規タブ作成へフォールバックする。誤ったタブをフォーカスするより
 * 新規タブが増える方が安全という判断 (issue #1044)。
 */
const tryFocusExistingTab = async (input: {
  readonly enabled: boolean
  readonly port?: ExistingTabActivationPort | undefined
  readonly url: string
}): Promise<boolean> => {
  if (!input.enabled || !input.port) {
    return false
  }
  let candidates: Awaited<ReturnType<ExistingTabActivationPort['listOpenTabs']>>
  try {
    candidates = await input.port.listOpenTabs()
  } catch {
    return false
  }
  const selected = selectExistingTabToFocus(candidates, input.url)
  if (!selected) {
    return false
  }
  return input.port.activateTab({
    expectedUrl: input.url,
    tabId: selected.id,
    windowId: selected.windowId,
  })
}
