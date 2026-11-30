import type { navigationMessagesEn } from './navigationMessages.en'

const navigationMessagesJa = {
  'sidebar.academy': 'TABBIN Academy',
  'sidebar.academyPreview': 'プレビュー',
  'htmlTitle.academy': 'TABBIN Academy',
  'htmlTitle.aiChat': 'AIチャット - TABBIN',
  'htmlTitle.analytics': '分析 - TABBIN',
  'htmlTitle.app': 'TABBIN',
  'htmlTitle.changelog': 'リリースノート - TABBIN',
  'htmlTitle.options': 'オプション - TABBIN',
  'htmlTitle.periodicExecution': '定期実行 - TABBIN',
  'htmlTitle.savedTabs': '保存したタブ - TABBIN',
  'sidebar.analytics': '分析',
  'sidebar.chat': 'チャット',
  'sidebar.collapse': 'サイドバーを小さくする',
  'sidebar.open': 'サイドバーを開く',
  'shortcuts.title': 'キーボードショートカット',
  'shortcuts.description': '{{page}} · 入力欄やダイアログの外で使えます。',
  'shortcuts.openHelp': 'ショートカット一覧を開く',
  'shortcuts.savedTabsSearch': '保存済みタブの検索欄に移動',
  'shortcuts.exitSelection': 'タブの選択を終了',
  'shortcuts.chatHistory': '会話履歴の表示を切り替え',
  'shortcuts.settingsContents': '設定の目次に移動',
  'sidebar.options': 'オプション',
  'sidebar.periodicExecution': '定期実行',
  'sidebar.resize': 'サイドバーの幅を調整',
  'sidebar.tabList': 'タブ一覧',
} as const satisfies Record<keyof typeof navigationMessagesEn, string>

export { navigationMessagesJa }
