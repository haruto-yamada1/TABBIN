import type { backupExportMessagesEn } from './backupExportMessages.en'

const backupExportMessagesJa = {
  'options.importExport.exportSizeLimit':
    'バックアップファイルの最大サイズ: {{maxSize}}。',
  'options.importExport.exportPreviewTitle': 'エクスポートプレビュー',
  'options.importExport.exportPreviewDescription':
    'JSON バックアップに含める対象を選択してください。この画面を開いた時点のデータを書き出します。',
  'options.importExport.preparingExport': 'バックアップの内容を確認中...',
  'options.importExport.exportSections': '書き出すデータを選択',
  'options.importExport.exportCollections': '含めるドメインとプロジェクト',
  'options.importExport.exportSharedUrls':
    '同じ URL が別の選択済みドメインやプロジェクトにもある場合、その URL は含まれます。',
  'options.importExport.exportUncollected':
    'ドメインやプロジェクトに属さない URL（{{count}}件）',
  'options.importExport.exportCollectionPages':
    'ドメインとプロジェクトのページ',
  'options.importExport.exportCounts': '選択したバックアップの件数',
  'options.importExport.exportPrivacy':
    '選択したデータには完全な URL・タイトル・メモが含まれ、AI 履歴や設定を選ぶとその内容も含まれます。共有前に機密情報がないか確認してください。外部へのアップロードは行いません。',
  'options.importExport.exportPartialWarning':
    '選択外のデータはファイル内で空になり、設定は既定値になります。部分バックアップの復元時も、置き換える対象だけを選択してください。保存タブを復元すると、現在の保存タブ全体が置き換わります。',
  'options.importExport.confirmExport': 'JSON バックアップをダウンロード',
  'options.importExport.omittedTitle':
    '上限を超えるため書き出さない項目: {{count}}件',
  'options.importExport.omittedDescription':
    '現在のデータには残ります。あとでこのバックアップから保存タブやAIチャット履歴を復元すると、復元後のデータには含まれません。',
  'options.importExport.omittedList': 'バックアップから除いた項目',
  'options.importExport.omittedPages': '除いた項目のページ',
  'options.importExport.omitted.url':
    'URL が長すぎるため、タブごと除きます（上限 {{limit}}）',
  'options.importExport.omitted.title':
    'タイトルが長すぎるため、タブごと除きます（上限 {{limit}}）',
  'options.importExport.omitted.favIcon':
    'サイトのアイコンだけを除きます（上限 {{limit}}）',
  'options.importExport.omitted.notes': 'メモだけを除きます（上限 {{limit}}）',
  'options.importExport.omitted.attachment':
    '添付ファイルを除きます（1件の上限 {{limit}}）',
  'options.importExport.omitted.attachmentTotal':
    '添付ファイルを除きます（合計の上限 {{limit}}。新しい会話を優先して残します）',
  'options.importExport.omitted.toolTrace':
    'AI のツール実行記録を除きます（1件の上限 {{limit}}）',
  'options.importExport.omitted.toolTraceTotal':
    'AI のツール実行記録を除きます（合計の上限 {{limit}}。新しい会話を優先して残します）',
  'options.importExport.exportLimitExceeded':
    '上限を超えているため、書き出せません: {{item}}（現在 {{actual}}、上限 {{limit}}）',
  'options.importExport.limit.attachments': '添付ファイルの件数',
  'options.importExport.limit.attachmentsPerMessage':
    '1つのメッセージの添付ファイル数',
  'options.importExport.limit.chartDataPoints': 'グラフのデータ数の合計',
  'options.importExport.limit.chartDataPointsPerChart': '1つのグラフのデータ数',
  'options.importExport.limit.keywordBytes': 'カテゴリのキーワードの長さ',
  'options.importExport.limit.keywordsPerEntity': '1つのカテゴリのキーワード数',
  'options.importExport.limit.messageContentBytes':
    'AIチャットのメッセージの長さ',
  'options.importExport.limit.messagesPerConversation':
    '1つの会話のメッセージ数',
  'options.importExport.limit.nameBytes':
    'プロジェクト・カテゴリ・グループの名前の長さ',
  'options.importExport.limit.serializedBytes': 'バックアップファイルのサイズ',
  'options.importExport.limit.toolTraces': 'AI のツール実行記録の件数',
} as const satisfies Record<keyof typeof backupExportMessagesEn, string>

export { backupExportMessagesJa }
