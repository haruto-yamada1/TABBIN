import type { backgroundContextMenuMessagesEn } from './backgroundContextMenuMessages.en'

const backgroundContextMenuMessagesJa = {
  'background.contextMenu.openSavedTabs': '保存したタブを開く',
  'background.contextMenu.saveAllTabs': 'ウィンドウのタブを確認して保存…',
  'background.contextMenu.saveAllWindowsTabs':
    'すべてのウィンドウのタブを確認して保存…',
  'background.contextMenu.saveCurrentTab': '現在のタブを保存',
  'background.contextMenu.saveLinkToTabbin': 'リンク先をTABBINに保存',
  'background.contextMenu.saveSameDomainTabs':
    '現在開いているドメインのタブをすべて保存',
  'background.contextMenu.saveAllTabsOnly':
    'ウィンドウのすべてのタブを保存（閉じない）',
  'background.contextMenu.saveAllWindowsTabsOnly':
    '他のウィンドウを含めすべてのタブを保存（閉じない）',
  'background.contextMenu.saveCurrentTabOnly': '現在のタブを保存（閉じない）',
  'background.contextMenu.saveSameDomainTabsOnly':
    '現在開いているドメインのタブをすべて保存（閉じない）',
  'background.contextMenu.saveSelectedTabs': '選択したタブを保存して閉じる',
  'background.contextMenu.saveSelectedTabsOnly':
    '選択したタブを保存（閉じない）',
  'background.saveTabs.allWindowsSaved':
    'すべてのウィンドウから{{count}}個のタブを保存しました',
  'background.saveTabs.currentTabSaved': '現在のタブを保存しました',
  'background.saveTabs.linkNotSavable':
    'このリンクは保存できません。URLまたは除外パターンを確認してください。',
  'background.saveTabs.linkNotSavableTitle': 'リンクを保存できません',
  'background.saveTabs.linkSaveFailed':
    '今回のリンク保存を完了できませんでした。もう一度お試しください。',
  'background.saveTabs.linkSaveFailedTitle': 'リンク保存に失敗しました',
  'background.saveTabs.linkSaved': 'リンク先をTABBINに保存しました',
  'background.saveTabs.linkSavedTitle': 'リンク保存',
  'background.saveTabs.notificationTitle': 'タブ保存',
  'background.saveTabs.noneSavedExtensionPage':
    '拡張機能のページは保存できません。',
  'background.saveTabs.notReopenableSummary':
    '{{count}}個のタブは、TABBINから開き直せないURL（file:// など）のため保存せず、開いたままにしました。',
  'background.saveTabs.discardedTabMessage':
    '対象のタブは休止中のため、元のタイトルを確認できません。保存せず、開いたままにしました。タブを表示してから、もう一度保存してください。',
  'background.saveTabs.unverifiedTitleSummary':
    '{{count}}個のタブは、休止中などの理由で元のタイトルを確認できないため保存せず、開いたままにしました。タブを表示してから、もう一度保存してください。',
  'background.saveTabs.noneSavedPinned':
    'ピン留めタブを除外する設定が有効なため、対象のピン留めタブは保存されませんでした。',
  'background.saveTabs.noneSavedTitle': 'タブは保存されませんでした',
  'background.saveTabs.noneSavedUrlPolicy':
    '対象のタブは保存できません。URLまたは除外パターンを確認してください。',
  'background.saveTabs.noneSelected':
    '選択されたタブがありません。タブバーでタブを選択してからお試しください。',
  'background.saveTabs.selectionUnavailable':
    'このウィンドウで選択されているタブを取得できませんでした。',
  'background.saveTabs.selectedTabSaved':
    '選択したタブを{{count}}個保存しました。',
  'background.saveTabs.selectedTabsSaved':
    '選択したタブを{{count}}個保存しました。',
  'background.saveTabs.selectedSkippedSummary':
    '{{count}}個をスキップしました。URL、ピン留め、除外設定を確認してください。',
  'background.saveTabs.selectedUnclosedSummary':
    '保存したタブのうち{{count}}個を閉じられませんでした。',
  'background.saveTabs.sameDomainSaved':
    '{{domain}}の{{count}}個のタブを保存しました',
  'background.saveTabs.skippedSummary':
    '保存できない{{count}}個のタブをスキップしました。',
  'background.saveTabs.allResaved':
    'すでに保存済みの{{count}}個のタブです。保存日時を更新しました。',
  'background.saveTabs.resavedSummary':
    'うち{{count}}個は保存済みのため保存日時を更新しました。',
  'background.saveTabs.resavedMovedSummary':
    'うち{{count}}個は保存済みのため、振り分け先を更新しました。',
  'background.saveTabs.linkAlreadySaved':
    'このリンクはすでに保存済みです。保存日時を更新しました。',
  'background.saveTabs.linkAlreadySavedTitle': '保存済み',
  'background.saveTabs.windowTabsSaved':
    '{{count}}個のタブが保存されました。タブを閉じます。',
  'background.saveTabs.keptOpen': 'タブは閉じていません。',
  'background.saveTabs.windowTabsSavedKeepOpen':
    '{{count}}個のタブが保存されました。',
} as const satisfies Record<
  keyof typeof backgroundContextMenuMessagesEn,
  string
>

export { backgroundContextMenuMessagesJa }
