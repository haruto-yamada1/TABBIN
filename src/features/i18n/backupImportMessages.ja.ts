import type { backupImportMessagesEn } from './backupImportMessages.en'

const backupImportMessagesJa = {
  'options.importExport.importConcurrentChange':
    '復元が完了しました。その後、別の画面でデータが更新されました。最新の状態を確認してください。',
  'options.importExport.backupDetails': 'バックアップの詳細',
  'options.importExport.diffTitle': '選択したデータの変更',
  'options.importExport.restoreSections': '復元するデータを選択',
  'options.importExport.selectionHelp':
    '選択を外したデータは現在の内容を保持します。保存タブとAI会話は関連するデータをまとめて復元します。',
  'options.importExport.diffCounts':
    '追加: {{added}} ・ 更新: {{updated}} ・ 削除: {{deleted}}',
  'options.importExport.noChanges': '選択したデータに変更はありません。',
  'options.importExport.diffPages': '変更一覧のページ',
  'options.importExport.previousPage': '前へ',
  'options.importExport.nextPage': '次へ',
  'options.importExport.section.savedTabs': '保存タブ',
  'options.importExport.section.userSettings': '設定',
  'options.importExport.section.aiChat': 'AIチャット履歴',
  'options.importExport.section.analyticsViews': '分析ビュー',
  'options.importExport.change.added': '追加',
  'options.importExport.change.updated': '更新',
  'options.importExport.change.deleted': '削除',
  'options.importExport.entity.urls': 'URL',
  'options.importExport.entity.collections': 'コレクション',
  'options.importExport.entity.categories': 'カテゴリ',
  'options.importExport.entity.groups': 'グループ',
  'options.importExport.entity.memberships': 'タブの配置',
  'options.importExport.entity.conversations': '会話',
  'options.importExport.entity.messages': 'メッセージ',
  'options.importExport.entity.userSettings': '設定',
  'options.importExport.entity.analyticsViews': '分析ビュー',
  'options.importExport.autoDeleteNoticeTitle':
    '取り込むと、{{count}}件の URL がすぐに自動削除の対象になります',
  'options.importExport.pauseAutoDelete': '自動削除を止めて取り込む',
  'options.importExport.pauseAutoDeleteDescription':
    '自動削除の期間を「自動削除しない」に変更します。URL は一覧に残り、元の保存日時も変わりません。「定期実行」画面で自動削除を再開すると、期限を過ぎた URL は削除の対象になります。',
  'options.importExport.keepAutoDeleteDescription':
    '自動削除を続けるため、対象の URL は取り込みの直後に一覧から消え、復元候補に移動します。復元できるのは{{days}}日間、最大{{max}}件です。',
  'options.importExport.autoDeletePaused':
    '取り込んだ URL が消えないように、自動削除を止めました。「定期実行」画面で再開できます。',
  'options.importExport.previewStale':
    'プレビュー後にデータが変更されました。戻ってファイルを選び直し、最新の差分を確認してください。',
} as const satisfies Record<keyof typeof backupImportMessagesEn, string>

export { backupImportMessagesJa }
