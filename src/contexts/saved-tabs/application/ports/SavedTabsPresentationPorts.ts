import type { BrowserTabPort } from './BrowserTabPort'
import type { BrowserWindowPort } from './BrowserWindowPort'
import type { CategoryAssignmentPort } from './CategoryAssignmentPort'
import type { MessagingPort } from './MessagingPort'
import type { OpenSavedTabsPort } from './OpenSavedTabsPort'
import type { SavedTabsSearchHistoryPort } from './SavedTabsSearchHistoryPort'
import type { SavedTabsSortPreferencesPort } from './SavedTabsSortPreferencesPort'
import type { StorageChangePort } from './StorageChangePort'

/** Non-persistence ports that the saved-tabs presentation layer may invoke. */
export type SavedTabsPresentationPorts = {
  readonly openSavedTabsPort?: OpenSavedTabsPort
  readonly sortPreferencesPort?: SavedTabsSortPreferencesPort
  readonly searchHistoryPort?: SavedTabsSearchHistoryPort
  readonly browserWindowPort?: BrowserWindowPort
  readonly browserTabPort: BrowserTabPort
  readonly categoryAssignmentPort: CategoryAssignmentPort
  readonly messagingPort: MessagingPort
  readonly storageChangePort: StorageChangePort
}
