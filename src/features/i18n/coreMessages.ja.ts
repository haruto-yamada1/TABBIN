import type { coreMessagesEn } from './coreMessages.en'

const coreMessagesJa = {
  'aiChat.attachments.add': 'ファイルを添付',
  'aiChat.attachments.contextTitle': '添付ファイルの内容:',
  'aiChat.attachments.decodeError':
    '{{filename}} の文字コードを判別できず、読み取れませんでした。UTF-8 のテキストとして保存し直してから、もう一度添付してください。',
  'aiChat.attachments.defaultName': '添付ファイル',
  'aiChat.attachments.deleteAria': '{{filename}}を削除',
  'aiChat.attachments.maxFileSize': '添付ファイルは 2 MB 以下にしてください。',
  'aiChat.attachments.maxFiles': '添付できるファイルは最大 {{count}} 件です。',
  'aiChat.attachments.readError': '添付ファイルを読み取れませんでした。',
  'aiChat.attachments.unsupportedType':
    'テキストファイルと画像ファイルのみ対応しています。',
  'aiChat.attachments.unsupportedTypeDetail':
    '{{filename}} は現在の AI チャットで扱えません ({{mediaType}})。',
  'aiChat.chatTitle': 'チャット',
  'aiChat.close': 'AIチャットを閉じる',
  'aiChat.connectionTimedOut':
    'AI の応答を待つ間に時間切れになり、接続が切れました。もう一度送信してください。続く場合は、より小さいモデルをお試しください。',
  'aiChat.copy.assistant': 'AI:',
  'aiChat.copy.attachments': '添付:',
  'aiChat.copy.user': 'ユーザー:',
  'aiChat.copyConversation': '会話をコピー',
  'aiChat.copyConversationError': '会話をコピーできませんでした',
  'aiChat.copyConversationSuccess': '会話をコピーしました',
  'aiChat.deleteConversationAria': '{{title}}を削除',
  'aiChat.deleteDescription': 'この操作は元に戻せません。',
  'aiChat.deleteTitle': 'この会話を削除しますか？',
  'aiChat.emptySelectModel': 'モデルを選択してください',
  'aiChat.history.clearSearch': '検索をクリア',
  'aiChat.history.empty': 'まだ保存された会話はありません',
  'aiChat.history.messageMatches': '一致したメッセージ: {{count}} 件',
  'aiChat.history.openSearchResultAria': '{{title}} の会話を開く',
  'aiChat.history.resumeHint': '保存済みの会話から再開できます',
  'aiChat.history.roleAssistant': 'AI',
  'aiChat.history.roleUser': 'あなた',
  'aiChat.history.searchAria': '会話履歴を検索',
  'aiChat.history.searchEmpty': '検索に一致する会話はありません',
  'aiChat.history.searchPlaceholder': '過去の会話を検索',
  'aiChat.history.startPrompt': '新しい会話を始めてください',
  'aiChat.history.titleMatched': 'タイトルに一致',
  'aiChat.historyHint': 'クリックして続きを開く',
  'aiChat.historyLoadError':
    '会話履歴を読み込めませんでした。ページを再読み込みして、もう一度お試しください。',
  'aiChat.historySaveError':
    '最新の会話変更を保存できませんでした。これ以上変更を失わないよう、続ける前にページを再読み込みしてください。',
  'aiChat.historyTitle': '最近の会話',
  'aiChat.inputLabel': 'AIに質問する',
  'aiChat.inputPlaceholder': '保存済みタブについて質問してください',
  'aiChat.inputPlaceholderSelectModel':
    '左下で Ollama モデルを選択してください',
  'aiChat.interests.categoryBias': 'カテゴリでは {{categories}} が目立ちます。',
  'aiChat.interests.categoryCountDescription': '最近保存したカテゴリ件数',
  'aiChat.interests.categoryCountTitle': 'カテゴリ別の保存数',
  'aiChat.interests.categoryShareDescription': '最近保存したカテゴリ比率',
  'aiChat.interests.categoryWeak': 'カテゴリ偏りはまだ弱めです。',
  'aiChat.interests.domainCountDescription': '最近保存したドメイン件数',
  'aiChat.interests.noDataSummary':
    'まだ保存データがないため、興味の傾向は判断できません。',
  'aiChat.interests.savedCountLabel': '保存数',
  'aiChat.interests.summary':
    '保存傾向から見ると {{domainSummary}} 周辺への関心が強く、{{categorySummary}}',
  'aiChat.interests.tentativeSummary':
    '保存件数が少なく判断材料が限られるため、まだ強い傾向は読み取りにくいです。',
  'aiChat.interests.topCategoriesTitle': 'よく保存しているカテゴリ',
  'aiChat.interests.topDomainsTitle': 'よく保存しているドメイン',
  'aiChat.interruptedResponse':
    '前回の応答は途中で中断されました。必要であれば、もう一度送信してください。',
  'aiChat.intro': '保存済みタブを質問できます。',
  'aiChat.modelListLoadError': 'モデル一覧を取得できませんでした',
  'aiChat.modelSettingsSaveError': 'モデル設定を保存できませんでした',
  'aiChat.newConversation': '新しい会話',
  'aiChat.ollama.checkCommand':
    '確認コマンドをコピーして貼り付けると状態を確認できます。',
  'aiChat.ollama.connectionError': 'Ollama に接続できませんでした。',
  'aiChat.ollama.connectionUrl': '接続先 URL:',
  'aiChat.ollama.copied': 'コピーしました',
  'aiChat.ollama.copy': 'コピー',
  'aiChat.ollama.copyCheckCommand': '確認コマンドをコピー',
  'aiChat.ollama.copyCommand': 'コマンドをコピー',
  'aiChat.ollama.copyError': '{{label}}をコピーできませんでした',
  'aiChat.ollama.copySuccess': '{{label}}をコピーしました',
  'aiChat.ollama.copyValue': '入力値をコピー',
  'aiChat.ollama.downloadUrl': 'ダウンロード URL:',
  'aiChat.ollama.faq': 'FAQ:',
  'aiChat.ollama.forbiddenError':
    'Ollama が拡張機能からのアクセスを拒否しました (403 Forbidden)。',
  'aiChat.ollama.loadModels': 'モデル一覧を取得',
  'aiChat.ollama.loading': '読み込み中...',
  'aiChat.ollama.loadingModelList': 'モデル一覧を読み込み中...',
  'aiChat.ollama.mac.step1':
    'Spotlight 検索で「ターミナル」と入力して開きます。',
  'aiChat.ollama.mac.step2': '次のコマンドをコピーして貼り付けます。',
  'aiChat.ollama.mac.step3': 'return キーを押します。',
  'aiChat.ollama.mac.step4': 'Ollama.app を終了します。',
  'aiChat.ollama.mac.step5': 'Ollama.app を起動し直します。',
  'aiChat.ollama.noModelsFound': 'モデルが見つかりません',
  'aiChat.ollama.notInstalledDownload':
    'まだ Ollama をインストールしていない場合は、先にダウンロードしてください。',
  'aiChat.ollama.notInstalledStart':
    'すでにインストール済みなら、Ollama を起動してください。',
  'aiChat.ollama.selectModel': 'モデルを選択',
  'aiChat.ollama.setOrigins': '次の値で OLLAMA_ORIGINS を設定してください。',
  'aiChat.ollama.tagsUrl': 'Tags URL:',
  'aiChat.ollama.unknown.step1':
    'OLLAMA_ORIGINS を設定してから Ollama を再起動してください。',
  'aiChat.ollama.unknown.step2': '設定する値は以下です。',
  'aiChat.ollama.win.step1':
    'Windows のスタートメニューで「環境変数」と入力します。',
  'aiChat.ollama.win.step2': '「システム環境変数の編集」を開きます。',
  'aiChat.ollama.win.step3': '表示された画面で「環境変数」を押します。',
  'aiChat.ollama.win.step4': '「ユーザー環境変数」の「新規」を押します。',
  'aiChat.ollama.win.step5': '変数名に OLLAMA_ORIGINS を入力します。',
  'aiChat.ollama.win.step6': '変数値に次の値を入力します。',
  'aiChat.ollama.win.step7': '保存してから Ollama を再起動します。',
  'aiChat.open': 'AIチャットを開く',
  'aiChat.pageAria': 'AIチャット画面',
  'aiChat.reasoning': '推論',
  'aiChat.resizeAria': 'AIチャットの幅を調整',
  'aiChat.responseError': 'AI からの応答を取得できませんでした。',
  'aiChat.scrollLatest': '最新メッセージへ移動',
  'aiChat.shimmer': '回答を組み立てています...',
  'aiChat.sidebarAria': 'AIチャットサイドバー',
  'aiChat.sources.one': '参照ソース {{count}}件',
  'aiChat.sources.other': '参照ソース {{count}}件',
  'aiChat.streaming.checkingTabs': '- 保存済みタブを確認しています。',
  'aiChat.streaming.receivedQuestion': '- 質問を受け取りました: {{prompt}}',
  'aiChat.streaming.toolsFollow':
    '- ステップ完了ごとにツール実行結果と推論を更新します。',
  'aiChat.tool.findUrlsByMonth.description':
    '指定した年月に保存されたタブを一覧化する。page/pageSize/sortDirection を指定できる',
  'aiChat.tool.findUrlsByMonth.title': '月別タブ検索',
  'aiChat.tool.generateSavedTabsAnalytics.description':
    '保存済みタブをドメイン、カテゴリ、プロジェクト、時系列で集計し、chartSpecs を返す。チャートや分析を求められたら優先して使う',
  'aiChat.tool.generateSavedTabsAnalytics.title': '保存分析',
  'aiChat.tool.getCurrentDateTime.description':
    '現在時刻を取得する。今日、今月、何日前、相対日付を扱う前に使う',
  'aiChat.tool.getCurrentDateTime.title': '現在時刻確認',
  'aiChat.tool.inferUserInterests.description':
    '保存傾向から興味のありそうなテーマを推定する',
  'aiChat.tool.inferUserInterests.title': '興味推定',
  'aiChat.tool.listSavedUrls.description':
    '現在保存されているタブを保存日時順に一覧化する。page/pageSize/sortDirection を指定できる',
  'aiChat.tool.listSavedUrls.title': '保存済みタブ一覧',
  'aiChat.tool.searchSavedUrls.description':
    'キーワードで保存済みタブを検索する。page/pageSize/sortDirection を指定できる',
  'aiChat.tool.searchSavedUrls.title': 'キーワードタブ検索',
  'aiChat.toolTrace.failureNote':
    'ツール実行に失敗しました。使用中のモデルが小さいために、引数が正しく生成できなかった可能性があります。より大きなモデルを使うか、質問を言い換えてお試しください。',
  'aiChat.toolTrace.hiddenToolCall':
    'ツール呼び出しの生データはここには表示しません。詳細は下の実行ツールの詳細で確認できます。',
  'aiChat.toolTrace.rawData': 'ツール呼び出しの生データ',
  'aiChat.toolTrace.running': '{{title}}を実行しています…',
  'aiChat.suggestion.favoriteContent': '最近よく保存しているカテゴリは？',
  'aiChat.suggestion.recentTabs': '今月追加したタブを教えて',
  'aiChat.suggestion.recommendation': 'どんなコンテンツが好きそうか教えて',
  'aiChat.systemPrompt.availableTools': '利用できるツール',
  'aiChat.systemPrompt.availableToolsDescription':
    'システムプロンプトに含めやすいよう、ツール名と説明を一覧表示しています。',
  'aiChat.systemPrompt.bodyLabel': 'システムプロンプト本文',
  'aiChat.systemPrompt.copySuffix': ' のコピー',
  'aiChat.systemPrompt.defaultName': 'デフォルト',
  'aiChat.systemPrompt.defaultTemplate':
    'あなたは TABBIN に保存されたタブの情報だけを根拠に答えるアシスタントです。\n保存データにない事実は推測しないでください。\n推測が含まれる場合は「保存傾向から見ると」と明示してください。\n月や期間に関する質問では、できるだけ具体的な年月を答えてください。\n現在どんなタブが保存されているかを聞かれたら、まず listSavedUrls を使って確認してください。\n保存済みタブが存在しないとは、tools の結果または保存済みタブ要約が空の場合にだけ答えてください。\n保存タブの整理を求められたら、listSavedUrls または searchSavedUrls で対象IDを読み、listOrganizationTargets でプロジェクト・カテゴリIDを確認してから proposeSavedTabsAction で提案してください。全toolは読み取り専用であり、提案はユーザーがプレビューを確認した後だけ実行されます。実行済みとは答えないでください。delete_urls は対象URLを全プロジェクトから削除するため、ユーザーが削除を明示した場合だけ提案してください。canonical URLの重複は整合性エラーであり、重複の自動削除は提案しないでください。\n返答は日本語で簡潔にしてください。',
  'aiChat.systemPrompt.duplicate': '複製',
  'aiChat.systemPrompt.empty': '利用可能なシステムプロンプトがありません',
  'aiChat.systemPrompt.inUse': '使用中',
  'aiChat.systemPrompt.listTitle': 'システムプロンプト',
  'aiChat.systemPrompt.managerTitle': 'システムプロンプト管理',
  'aiChat.systemPrompt.nameLabel': 'プロンプト名',
  'aiChat.systemPrompt.new': '新規作成',
  'aiChat.systemPrompt.openSettings': 'システムプロンプト設定を開く',
  'aiChat.systemPrompt.placeholder': 'プロンプト',
  'aiChat.systemPrompt.save': '保存',
  'aiChat.systemPrompt.saveError': 'システムプロンプトを保存できませんでした',
  'aiChat.systemPrompt.reloadRequired':
    '保存済みのプロンプトを読み直しました。内容を確認してから再度保存してください。',
  'aiChat.systemPrompt.saving': '保存中...',
  'aiChat.systemPrompt.select': 'システムプロンプトを選択',
  'aiChat.systemPrompt.settingsTooltip': 'システムプロンプト設定',
  'aiChat.systemPrompt.switchSaveError':
    'システムプロンプトの切り替えを保存できませんでした',
  'aiChat.systemPrompt.validation.duplicate':
    '同じ名前のプロンプトは保存できません。',
  'aiChat.systemPrompt.validation.empty':
    'プロンプト名とシステムプロンプト本文を入力してください。',
  'aiChat.systemPrompt.validation.maxLength':
    'プロンプト名は {{count}} 文字以内で入力してください。',
  'aiChat.toolsRun': '実行ツール',
  'analytics.aiSummary': 'AI が生成した分析チャートです。',
  'analytics.canvasTitle': '分析キャンバス',
  'analytics.chart.dailySavedTrend': '日別の保存推移',
  'analytics.chart.descriptionAggregated': '{{count}} 件の保存データを集計',
  'analytics.chart.descriptionCompareCustomOnly':
    '{{count}} 件の保存データを集計。この分類と条件で数えるのはカスタム保存だけで、ドメイン保存は含みません',
  'analytics.chart.descriptionCompareDomainOnly':
    '{{count}} 件の保存データを集計。この分類と条件で数えるのはドメイン保存だけで、カスタム保存は含みません',
  'analytics.chart.descriptionCompareMode':
    '{{count}} 件の保存データをモード別に比較',
  'analytics.chart.monthlySavedTrend': '月別の保存推移',
  'analytics.chart.savedCountByCollection': 'コレクションごとの保存数',
  'analytics.chart.savedCountByCollectionCategory':
    'コレクションカテゴリごとの保存数',
  'analytics.chart.savedCountByDomain': 'ドメインごとの保存数',
  'analytics.chart.savedCountByParentCategory': '親カテゴリごとの保存数',
  'analytics.chart.savedCountByProject': 'プロジェクトごとの保存数',
  'analytics.chart.savedCountByProjectCategory':
    'プロジェクトカテゴリごとの保存数',
  'analytics.chart.savedCountBySubCategory': '子カテゴリごとの保存数',
  'analytics.chart.seriesCustomMode': 'カスタム保存',
  'analytics.chart.seriesDomainMode': 'ドメイン保存',
  'analytics.chart.seriesSavedCount': '保存数',
  'analytics.chart.seriesShare': '割合',
  'analytics.chart.weeklySavedTrend': '週別の保存推移',
  'analytics.chartType.area': '面グラフ',
  'analytics.chartType.bar': '棒グラフ',
  'analytics.chartType.line': '折れ線',
  'analytics.chartType.pie': '円グラフ',
  'analytics.chartType.radar': 'レーダー',
  'analytics.chartTypeLabel': 'グラフ種別',
  'analytics.conditionsTitle': '分析条件',
  'analytics.deleteAllAria': 'この項目のタブをすべて削除',
  'analytics.deleteTabsError': 'タブを削除できませんでした',
  'analytics.deleteViewAria': '{{name}}を削除',
  'analytics.drilldownCount': '{{count}}件',
  'analytics.drilldownEmpty': '該当する保存タブはありません。',
  'analytics.drilldownTitle': '項目に含まれる保存タブ',
  'analytics.groupBy.domain': 'ドメイン',
  'analytics.groupBy.collection': 'コレクション',
  'analytics.groupBy.collectionCategory': 'コレクションカテゴリ',
  'analytics.groupBy.collectionGroup': 'コレクショングループ',
  'analytics.groupBy.parentCategory': '親カテゴリ',
  'analytics.groupBy.project': 'プロジェクト',
  'analytics.groupBy.subCategory': '子カテゴリ',
  'analytics.groupBy.timeRecent': '時系列（直近）',
  'analytics.groupBy.timeTop': '時系列（件数）',
  'analytics.groupByLabel': '集計軸',
  'analytics.limitLabel': '上位件数',
  'analytics.collectionType.all': 'すべてのコレクション',
  'analytics.collectionType.custom': 'カスタムコレクション',
  'analytics.collectionType.domain': 'ドメインコレクション',
  'analytics.collectionTypeLabel': 'コレクション種別',
  'analytics.metric.firstSaved': 'URLの初回保存',
  'analytics.metric.lastSaved': '最終保存アクティビティ',
  'analytics.metric.membershipAdded': 'コレクションへの追加',
  'analytics.metricLabel': '指標',
  'analytics.open': '開く',
  'analytics.openAllAria': 'この項目のタブをすべて開く',
  'analytics.openingAll': '{{count}}件のURLを開いています…',
  'analytics.openAria': '{{title}} を開く',
  'analytics.saveView': '保存する',
  'analytics.savedViewsDescription':
    '保存した分析条件をここから再利用できます。',
  'analytics.savedViewsEmpty': 'まだ保存された分析ビューはありません。',
  'analytics.savedViewsTitle': '保存済みビュー',
  'analytics.summary':
    '{{count}} 件の保存データから「{{title}}」を作成しました。',
  'analytics.uncategorized': '未分類',
  'analytics.loadError': '分析データを読み込めませんでした',
  'analytics.updateViewsError': '保存ビューを更新できませんでした',
  'analytics.viewName': 'ビュー名',
  'analytics.viewNameDuplicate': 'このビュー名は既に存在しています',
  'analytics.viewNameRequired': 'ビュー名を入力してください',
  'background.aiChat.emptyAnswer.noText':
    'AI が回答の文章を返しませんでした。もう一度質問するか、別のモデルでお試しください。',
  'background.aiChat.emptyAnswer.stepLimit':
    'AI がツールの実行を上限の{{count}}回まで繰り返し、回答の文章を作れませんでした。期間やサイトを絞って、もう一度質問してください。',
  'background.aiChat.intent.interests': '保存傾向の推定',
  'background.aiChat.intent.list': '保存済みタブの一覧確認',
  'background.aiChat.intent.search': '保存済みタブの検索と要約',
  'background.aiChat.intent.time': '期間や追加時期の確認',
  'background.aiChat.none': 'なし',
  'background.aiChat.ollama.macTitle': 'macOS で Ollama.app を使う場合:',
  'background.aiChat.ollama.setOriginsValue':
    'OLLAMA_ORIGINS に {{value}} を設定してください。',
  'background.aiChat.reasoning.intentLabel': '質問の解釈:',
  'background.aiChat.reasoning.policyLabel': '回答方針:',
  'background.aiChat.reasoning.policyWithTools':
    'ツール結果を保存済みタブの根拠として使って回答しました。',
  'background.aiChat.reasoning.policyWithoutTools':
    '保存済みタブの要約コンテキストを直接参照して回答しました。',
  'background.aiChat.reasoning.referenceLabel': '参照対象:',
  'background.aiChat.reasoning.toolsLabel': '使用ツール:',
  'background.aiChat.recentTabs': '最近保存したタブ一覧:',
  'background.aiChat.savedTabsCount': '保存済みタブ {{count}} 件',
  'background.aiChat.toolSummary.callReviewed': '呼び出し内容を確認しました。',
  'background.aiChat.toolSummary.fetchedCount':
    '{{count}} 件の結果を確認しました。',
  'background.aiChat.toolSummary.fetchedWithTotal':
    '{{count}} 件を取得しました。総件数は {{total}} 件です。',
  'background.aiChat.toolSummary.resultRetrieved': '結果を取得しました。',
  'changelog.heading': 'リリースノート',
  'common.cache': 'キャッシュ',
  'common.cancel': 'キャンセル',
  'common.no': 'なし',
  'common.yes': 'あり',
  'common.close': '閉じる',
  'common.confirm': '確定',
  'common.console': 'コンソール',
  'common.copy': 'コピー',
  'common.delete': '削除',
  'common.remove': '取り除く',
  'common.enterUrl': 'URLを入力...',
  'common.input': '入力',
  'common.instructions': '手順',
  'common.loading': '読み込み中...',
  'common.loadingLabel': '読み込み中',
  'common.manage': '管理',
  'common.modelContextUsage': 'モデルのコンテキスト使用量',
  'common.next': '次へ',
  'common.nextBranch': '次の分岐',
  'common.nextSlide': '次のスライド',
  'common.noConsoleOutput': 'コンソール出力はありません',
  'common.noDescription': '説明はありません',
  'common.noStackFrames': 'スタックフレームはありません',
  'common.open': '開く',
  'common.output': '出力',
  'common.parameters': 'パラメーター',
  'common.pausePreview': 'プレビュー停止',
  'common.playPreview': 'プレビュー再生',
  'common.preview': 'プレビュー',
  'common.previous': '前へ',
  'common.previousBranch': '前の分岐',
  'common.previousSlide': '前のスライド',
  'common.reasoning': '推論',
  'common.requestBody': 'リクエスト本文',
  'common.required': '必須',
  'common.reset': 'リセット',
  'common.response': 'レスポンス',
  'common.result': '結果',
  'common.searchMicrophones': 'マイクを検索...',
  'common.stop': '停止',
  'common.submit': '送信',
  'common.thinking': '考え中...',
  'common.thoughtForFewSeconds': '数秒考えました',
  'common.thoughtForSeconds': '{{count}} 秒考えました',
  'common.togglePlan': 'プランを切り替え',
  'common.toggleSidebar': 'サイドバーを切り替え',
  'common.toggleValueVisibility': '値の表示を切り替え',
  'common.tools': 'ツール',
  'common.totalCost': '合計コスト',
  'common.undo': '元に戻す',
  'common.uploadFiles': 'ファイルをアップロード',
  'common.usedSources.one': '使用したソース {{count}} 件',
  'common.usedSources.other': '使用したソース {{count}} 件',
  'language.english': 'English',
  'language.japanese': '日本語',
  'language.label': '表示言語',
  'language.system': 'システム設定',
  'options.autoDelete.14days': '14日',
  'options.autoDelete.180days': '6ヶ月',
  'options.autoDelete.1day': '1日',
  'options.autoDelete.1hour': '1時間',
  'options.autoDelete.30days': '30日',
  'options.autoDelete.365days': '1年',
  'options.autoDelete.7days': '7日',
  'options.autoDelete.allWindows': '「すべて開く」を新しいウィンドウで開く',
  'options.autoDelete.allWindowsDescription':
    'オンにすると、「すべて開く」ボタンで新しいウィンドウを作成し、タブを開きます。',
  'options.autoDelete.apply': '設定する',
  'options.autoDelete.background': 'バックグラウンドタブで開く',
  'options.autoDelete.confirmDeleteAll': 'すべて削除前に確認する',
  'options.autoDelete.confirmDeleteAllDescription':
    'オンにすると、カテゴリごとにすべてのタブを削除する前に確認ダイアログを表示します。',
  'options.autoDelete.confirmDeleteEach': 'タブ削除前に確認する',
  'options.autoDelete.confirmDeleteEachDescription':
    'オンにすると、タブを削除する前に確認ダイアログを表示します。',
  'options.autoDelete.confirmMessage':
    '自動削除期間を「{{periodLabel}}」に設定します。\n\n{{warningMessage}}\n\n続行しますか？',
  'options.autoDelete.disabled': '自動削除を無効にしました',
  'options.autoDelete.enabled':
    '自動削除期間を「{{periodLabel}}」に設定しました',
  'options.autoDelete.excludePinned': '固定タブ（ピン留め）を除外する',
  'options.autoDelete.excludePinnedDescription':
    'オンにすると、ピン留めされたタブは保存対象から除外されます。',
  'options.autoDelete.externalDrop':
    '別ブラウザへドラッグ&ドロップした後、リストから自動的に削除する',
  'options.autoDelete.externalDropDescription':
    'オンにすると、保存したタブを別ブラウザへドラッグ&ドロップした際にリストから削除します。',
  'options.autoDelete.openAfter':
    '保存したタブを開いた後、リストから自動的に削除する',
  'options.autoDelete.focusExistingOpenTab':
    '保存したURLが既に開いている場合は、そのタブへ移動する',
  'options.autoDelete.focusExistingOpenTabDescription':
    'オンにすると、保存したタブを通常クリックで開く際に同じURLのタブが既にあれば、新しいタブを作らずそのタブへ移動します（修飾キー付きクリックや「すべて開く」には適用されません）。この場合、保存リストからは削除されません。「バックグラウンドタブで開く」設定は、新しいタブを開く場合にのみ適用されます。',
  'options.autoDelete.openAfterDescription':
    'TABBINから保存したタブを開いたときに、そのタブを保存リストから削除します。',
  'options.autoDelete.openTabs': '開いているタブを保存リストから自動削除する',
  'options.autoDelete.openTabsDescription':
    'オンにすると、通常ウィンドウで開いているタブとURLが完全に一致する項目をすぐに削除します。TABBINを閉じている間に開いたタブも対象です。ブラウザのタブは閉じません。',
  'options.autoDelete.periodLabel': 'タブの自動削除期間',
  'options.autoDelete.saveError': '設定の保存に失敗しました',
  'options.autoDelete.saveInBackground': 'バックグラウンドタブで開く',
  'options.autoDelete.saveInBackgroundDescription':
    'オンにすると、保存したタブをバックグラウンドで開きます。',
  'options.autoDelete.savedTime': '保存日時を表示する',
  'options.autoDelete.savedTimeDescription':
    'オンにすると、保存タブ一覧に保存された日時が表示されます。',
  'options.autoDelete.selectPlaceholder': '自動削除期間を選択',
  'options.autoDelete.shorterWarning':
    '現在よりも短い期間に設定するため、一部のタブがすぐに復元候補に移動する場合があります。',
  'options.autoDelete.title': '自動削除',
  'options.autoDelete.validateWarning':
    '設定した期間より古いタブはすぐに復元候補に移動する場合があります。',
  'options.autoDelete.zero': '自動削除しない',
  'options.backupRestore': 'バックアップと復元',
  'options.behavior.description':
    'オンにすると、すべてのタブを新しいウィンドウで開きます。',
  'options.behaviorSettings': 'タブの挙動設定',
  'options.categories.addError': 'カテゴリの追加に失敗しました。',
  'options.categories.duplicate': '同じ名前のカテゴリがすでに存在します。',
  'options.categories.validation.maxLength':
    'カテゴリ名は25文字以下にしてください',
  'options.clickBehavior.allWindows': '他のウィンドウを含めすべてのタブを保存',
  'options.clickBehavior.currentTab': '現在のタブを保存',
  'options.clickBehavior.sameDomain':
    '現在開いているドメインのタブをすべて保存',
  'options.clickBehavior.windowTabs': 'ウィンドウのすべてのタブを保存',
  'options.clickBehaviorLabel': '拡張機能ボタンをクリックした時の挙動',
  'options.clickBehaviorPlaceholder': 'クリック時の挙動を選択してください',
  'options.color.accent': 'アクセント背景',
  'options.color.accentForeground': 'アクセントテキスト',
  'options.color.advancedSettings': '詳細設定',
  'options.color.background': '背景',
  'options.color.border': 'ボーダー',
  'options.color.card': 'カード背景',
  'options.color.cardForeground': 'カードテキスト',
  'options.color.chart1': 'チャート1',
  'options.color.chart2': 'チャート2',
  'options.color.chart3': 'チャート3',
  'options.color.chart4': 'チャート4',
  'options.color.chart5': 'チャート5',
  'options.color.destructive': 'デストラクティブ背景',
  'options.color.destructiveForeground': 'デストラクティブテキスト',
  'options.color.foreground': 'テキスト',
  'options.color.hexLabel': 'HEXカラーコード',
  'options.color.hexPlaceholder': '例: #FF5733, #3366CC',
  'options.color.input': '入力背景',
  'options.color.muted': '控えめ背景',
  'options.color.mutedForeground': 'サブテキスト',
  'options.color.pickerLabel': 'カラーピッカー',
  'options.color.popover': 'ポップオーバー',
  'options.color.popoverForeground': 'ポップオーバーテキスト',
  'options.color.presetApplied': '配色プリセットを適用しました',
  'options.color.presetDarkVivid': 'ダーク映え',
  'options.color.presetError': '配色プリセットの適用に失敗しました',
  'options.color.presetHighContrast': 'ハイコントラスト',
  'options.color.presetStandard': '標準',
  'options.color.presetTitle': '配色プリセット',
  'options.color.primary': 'プライマリ背景',
  'options.color.primaryForeground': 'プライマリテキスト',
  'options.color.resetError': 'カラー設定のリセットに失敗しました',
  'options.color.resetSuccess': 'カラー設定をリセットしました',
  'options.color.ring': 'リング',
  'options.color.secondary': 'セカンダリ背景',
  'options.color.secondaryForeground': 'セカンダリテキスト',
  'options.color.sidebar': 'サイドバー背景',
  'options.color.sidebarAccent': 'サイドバー アクセント背景',
  'options.color.sidebarAccentForeground': 'サイドバー アクセントテキスト',
  'options.color.sidebarBorder': 'サイドバー ボーダー',
  'options.color.sidebarForeground': 'サイドバー テキスト',
  'options.color.sidebarPrimary': 'サイドバー プライマリ背景',
  'options.color.sidebarPrimaryForeground': 'サイドバー プライマリテキスト',
  'options.color.sidebarRing': 'サイドバー リング',
  'options.contact': 'お問い合わせ',
  'options.contactDescription':
    'Google Formsを使用します。※画像アップロード可能な設定ですので、Googleアカウントでのログインが必要です。',
  'options.startupPage.title': '起動時の TABBIN 表示',
  'options.startupPage.modeLabel': 'ブラウザ起動時',
  'options.startupPage.off': 'TABBIN を開かない',
  'options.startupPage.background': 'バックグラウンドで開く',
  'options.startupPage.foreground': '前面に表示する',
  'options.startupPage.pinLabel': '起動時に開くタブをピン留めする',
  'options.startupPage.pinDescription':
    '起動時に TABBIN が新しいタブを開く場合に適用されます。',
  'options.excludePatterns.add': '追加',
  'options.excludePatterns.empty': '除外パターンはありません',
  'options.excludePatterns.help':
    'これらのパターンに一致するURLは保存されず、タブも閉じられません。',
  'options.excludePatterns.label': '保存・閉じない URL パターン',
  'options.excludePatterns.placeholder': '例: chrome-extension://',
  'options.excludePatterns.removeAria': '除外パターン {{pattern}} を取り除く',
  'options.excludePatterns.title': '除外設定',
  'options.fontSize.currentValue': '現在の値: {{value}}%',
  'options.fontSize.description': 'フォントサイズを調整できます。',
  'options.fontSize.inputLabel': 'フォントサイズ (%)',
  'options.fontSize.rangeLabel': 'フォントサイズスライダー',
  'options.importExport.back': '戻る',
  'options.importExport.cancel': 'キャンセル',
  'options.importExport.confirmImport': 'インポートを実行',
  'options.importExport.dialogDescription':
    '以前にエクスポートしたバックアップファイルから設定とタブデータを復元します。',
  'options.importExport.dialogTitle': '設定とタブデータのインポート',
  'options.importExport.dropActive': 'ファイルをドロップ',
  'options.importExport.dropIdle': 'JSONファイルをドラッグ&ドロップ',
  'options.importExport.export': '設定とタブデータをエクスポート',
  'options.importExport.exportError': 'エクスポート中にエラーが発生しました',
  'options.importExport.exportSuccess':
    '設定とタブデータをエクスポートしました',
  'options.importExport.exporting': 'エクスポート中...',
  'options.importExport.fileTooLarge':
    'ファイルが大きすぎます。最大サイズは{{maxSize}}です。',
  'options.importExport.import': '設定とタブデータをインポート',
  'options.importExport.importError': 'インポートに失敗しました',
  'options.importExport.importFormatError':
    'インポートされたデータの形式が正しくありません',
  'options.importExport.importing': 'インポート中...',
  'options.importExport.invalidJson': 'JSONファイルを選択してください',
  'options.importExport.previewAiChat': 'AIチャット履歴: {{hasAiChat}}',
  'options.importExport.previewAiChatLabel': 'AIチャット履歴',
  'options.importExport.previewAnalytics': '分析ビュー: {{hasAnalytics}}',
  'options.importExport.previewCategoriesLabel': 'カテゴリ数',
  'options.importExport.previewDescription':
    'インポート前にデータの内容を確認してください。',
  'options.importExport.previewDomainsLabel': 'ドメイン数',
  'options.importExport.previewProjectsLabel': 'プロジェクト数',
  'options.importExport.previewTimestampLabel': 'バックアップ日時',
  'options.importExport.previewTitle': 'インポートプレビュー',
  'options.importExport.previewVersionLabel': 'バックアップバージョン',
  'options.importExport.readError': 'ファイルの読み込みに失敗しました',
  'options.importExport.recoveryDescription':
    '{{createdAt}} に保存されました。{{expiresAt}} まで利用できます。',
  'options.importExport.recoveryRestore': '元のデータに戻す',
  'options.importExport.recoveryRestoreConfirmAction': '復元する',
  'options.importExport.recoveryRestoreConfirmDescription':
    '現在のデータをこの回復ポイントで置き換えます。現在のデータも復元前に回復ポイントとして保存されます。',
  'options.importExport.recoveryRestoreConfirmTitle':
    'インポート前のデータに戻しますか？',
  'options.importExport.recoveryRestoreError':
    '元のデータに戻すことができませんでした',
  'options.importExport.recoveryRestoreSuccess': '元のデータに戻しました',
  'options.importExport.recoveryRestoring': '復元中...',
  'options.importExport.recoveryTitle': '回復ポイントがあります',
  'options.importExport.replaceDescription':
    '選択したデータを置き換えます。追加・更新・削除を確認してから実行してください。実行前のデータは回復ポイントに保存されます。',
  'options.importExport.replaceLabel': '警告',
  'options.importExport.replaceSuccess':
    '選択したデータを復元しました（バージョン: {{version}}、作成日時: {{timestamp}}）{{unresolved}}',
  'options.importExport.replaceWarning':
    '選択したデータを置き換えます。追加・更新・削除を確認してから実行してください。実行前のデータは回復ポイントに保存されます。',
  'options.importExport.scopeDescription':
    'バックアップには、保存済みURL、カテゴリ、カスタムプロジェクト、分析データ、AIチャット履歴、AI設定が含まれます。',
  'options.importExport.scopeTitle': 'バックアップ対象',
  'options.importExport.selectFile': 'クリックしてファイルを選択',
  'options.importExport.unsupportedFutureBackup':
    'このバックアップは新しいバージョンで作成されているため、現在のバージョンではインポートできません。',
  'options.importExport.unsupportedLegacyBackup':
    'このバックアップ形式はサポートされていません。',
  'options.importExport.unresolvedWarning':
    '（注意: {{count}}個のドメインでURL実体が欠損していたため、{{placeholderCount}}件の代替URLを生成しました）',
  'options.importExport.uploadTitle': '設定とタブデータのインポート',
  'options.ollama.baseUrlDescription':
    'ローカルの Ollama の接続先を選択します。localhost で接続できない場合は 127.0.0.1 をお試しください。変更は自動保存され、モデルの読み込みとチャットに使用されます。',
  'options.ollama.baseUrlLabel': 'Ollama の接続先 URL',
  'options.ollama.title': 'Ollama 接続設定',
  'options.persistenceRecovery.actionFailed':
    '操作を完了できませんでした。もう一度お試しください。',
  'options.persistenceRecovery.backup': '現在のデータをバックアップ',
  'options.persistenceRecovery.backupPrivacy':
    '緊急バックアップには非公開のURL、タイトル、メモ、AIの内容が含まれます。安全な場所に保管してください。',
  'options.persistenceRecovery.copyDiagnostic': 'エラーコードをコピー',
  'options.persistenceRecovery.description':
    '保存データを読み取れませんでした。既存のデータは削除されていません。',
  'options.persistenceRecovery.diagnostic': 'エラーコード',
  'options.persistenceRecovery.diskWriteFailed':
    'ブラウザの保存領域への書き込みに失敗しました。',
  'options.persistenceRecovery.preflightFailed':
    '利用可能なブラウザの保存領域を確認できませんでした。',
  'options.persistenceRecovery.quotaExceeded':
    'データの更新に必要なブラウザの保存領域を確保できませんでした。',
  'options.persistenceRecovery.recheck': '事前確認を再実行して再試行',
  'options.persistenceRecovery.repair': '保存を確認して修復',
  'options.persistenceRecovery.repairDescription':
    'この問題は TABBIN で修復できます。保存した URL は失われません。先に救出データをエクスポートし、ファイルが保存されたことを確認してから修復してください。',
  'options.persistenceRecovery.retry': '再試行',
  'options.persistenceRecovery.rescueDescription':
    '手動での修復用に保存タブをエクスポートできます。個人データを含み、バックアップとしてはインポートできません。安全な場所に保管してください。',
  'options.persistenceRecovery.rescueExport':
    '保存タブの救出データをエクスポート',
  'options.persistenceRecovery.storageUnavailable':
    'ブラウザの保存領域を現在利用できません。',
  'options.persistenceRecovery.title': '保存領域の復旧が必要です',
  'hiddenUrlNotice.description':
    '以前の「元に戻す」の影響で、一覧から外れた可能性があります。保存データは残っており、一覧に戻せます。戻すと、最後の保存日時は戻した時刻になります。',
  'hiddenUrlNotice.failed': '一覧に戻せませんでした。もう一度お試しください。',
  'hiddenUrlNotice.label': '一覧に表示されていない保存済み URL',
  'hiddenUrlNotice.later': 'あとで',
  'hiddenUrlNotice.moreUrls': 'ほか {{count}} 件',
  'hiddenUrlNotice.relist': '一覧に戻す',
  'hiddenUrlNotice.relisted': '{{count}} 件の URL を一覧に戻しました。',
  'hiddenUrlNotice.showUrls': '対象の URL を表示',
  'hiddenUrlNotice.title':
    '一覧に表示されていない保存済みの URL が {{count}} 件あります',
  'persistenceMigrationNotice.dismiss': '移行に関するお知らせを閉じる',
  'persistenceMigrationNotice.importExportLink': 'Import / Export を開く',
  'persistenceMigrationNotice.title': 'データの保存方式を更新しました。',
  'persistenceMigrationNotice.warning':
    '旧形式のバックアップは現在インポートできません。',
  'options.previewColorCustomization': 'カラーカスタマイズ',
  'options.previewColorCustomizationReset': 'リセット',
  'options.previewFontSizeCustomization': 'フォントサイズ',
  'options.related.periodicExecutionDescription':
    '自動削除の期間と見直しリマインダーは「定期実行」画面で設定します。',
  'options.releaseNotes': 'リリースノート',
  'options.showRelativeSavedTime': '保存日時を相対表示する',
  'options.showOpenTabs': '今開いているタブを表示する',
  'options.showOpenTabsDescription':
    '保存済みタブのうち、今開いているものをドメインモードとカスタムモードの上部に表示します。',
  'options.showSavedTime': '保存日時を表示する',
  'options.showSavedTimeDescription':
    'オンにすると、保存タブ一覧に保存された日時が表示されます。',
  'options.title': 'オプション',
  'options.toc.pageAccess': 'ページアクセス',
  'options.toc.title': '目次',
  'periodicExecution.title': '定期実行',
  'periodicExecution.description':
    '保存タブの整理リマインダーの通知予定と、自動削除までの期間を設定します。',
  'periodicExecution.related.optionsDescription':
    'タブの挙動（開いたタブの自動削除など）、Ollama 接続、Import / Export は「オプション」画面で設定します。',
  'periodicExecution.related.title': '関連設定',
  'savedTabs.addProject': 'プロジェクト追加',
  'savedTabs.category.dragHandleAria':
    'ドラッグしてカテゴリ「{{name}}」を並べ替える',
  'savedTabs.category.deleteAllItemName': 'このカテゴリのドメイン',
  'savedTabs.category.deleteAllWarning':
    'カテゴリ内のすべてのドメインを削除します。この操作は元に戻せません。',
  'savedTabs.categoryCardAria': 'カテゴリ: {{name}}',
  'savedTabs.categoryGroupAria': '{{name}} カテゴリグループ',
  'savedTabs.categoryManagement.addDomainLabel': '新しいドメインを追加',
  'savedTabs.categoryManagement.addDomainPlaceholder':
    'カテゴリに追加するドメインを選択',
  'savedTabs.categoryManagement.addDomainTooltip':
    '選択したドメインを親カテゴリに追加',
  'savedTabs.categoryManagement.deleteAction': '親カテゴリを削除',
  'savedTabs.categoryManagement.deleteConfirmDescription':
    '親カテゴリ「{{name}}」を削除しますか？この操作は元に戻せません。',
  'savedTabs.categoryManagement.deleteConfirmDomains':
    'このカテゴリには {{count}} 件のドメインが関連付けられています。削除すると、ドメインと親カテゴリの関連付けも削除されます。',
  'savedTabs.categoryManagement.nameLabel': '親カテゴリ名',
  'savedTabs.categoryManagement.noAvailableDomains':
    '追加できるドメインがありません。',
  'savedTabs.categoryManagement.registeredDomainsEmpty':
    '登録されているドメインがありません',
  'savedTabs.categoryManagement.registeredDomainsLabel': '登録済みドメイン',
  'savedTabs.categoryManagement.removeDomainAria': 'ドメインを取り除く',
  'savedTabs.categoryManagement.removeDomainAriaWithName':
    'ドメイン {{name}} を取り除く',
  'savedTabs.categoryManagement.renameAction': '親カテゴリ名を変更',
  'savedTabs.categoryManagement.renameError':
    '親カテゴリ名の更新に失敗しました',
  'savedTabs.categoryManagement.renamePlaceholder':
    '例: ビジネスツール、技術情報',
  'savedTabs.categoryManagement.renamePrompt':
    '「{{name}}」の新しい親カテゴリ名を入力してください',
  'savedTabs.categoryManagement.renamed':
    'カテゴリ名を「{{before}}」から「{{after}}」に変更しました',
  'savedTabs.categoryManagement.reorderCanceled':
    '親カテゴリの並び替えをキャンセルしました',
  'savedTabs.categoryManagement.reorderUpdateError':
    '親カテゴリ順序の更新に失敗しました',
  'savedTabs.categoryManagement.reorderUpdated':
    '親カテゴリの順序を変更しました',
  'savedTabs.categoryManagement.title': '「{{name}}」の親カテゴリ管理',
  'savedTabs.categoryModal.allCategorized':
    'すべてのドメインがカテゴリに分類されています',
  'savedTabs.categoryModal.assignmentGuideAction': 'ドメインを割り当てる',
  'savedTabs.categoryModal.assignmentGuideDescription':
    '次に、下のドメイン一覧で割り当てるドメインにチェックを入れてください。割り当てたドメインはドメインモードの一覧でこのカテゴリの下に表示され、この一覧のチェック状態でも確認できます。',
  'savedTabs.categoryModal.assignmentGuideTitle': '「{{name}}」を作成しました',
  'savedTabs.categoryModal.createAction': 'カテゴリを作成',
  'savedTabs.categoryModal.createGuide':
    'カテゴリを作成すると、続けて下のドメイン一覧でドメインを割り当てられます。割り当てたドメインは、ドメインモードの一覧でこのカテゴリの下にまとまって表示されます。',
  'savedTabs.categoryModal.belongsToCategory': '所属カテゴリ: {{name}}',
  'savedTabs.categoryModal.createError': 'カテゴリの作成に失敗しました',
  'savedTabs.categoryModal.createLabel': '新規親カテゴリ名',
  'savedTabs.categoryModal.created': 'カテゴリを作成しました',
  'savedTabs.categoryModal.currentCategory': '現在選択中のカテゴリ: {{name}}',
  'savedTabs.categoryModal.deleteConfirmDescription':
    '親カテゴリ「{{name}}」を削除しますか？この操作は元に戻せません。',
  'savedTabs.categoryModal.deleteConfirmDomains':
    'このカテゴリには {{count}} 件のドメインが関連付けられています。削除すると、ドメインと親カテゴリの関連付けも削除されます。',
  'savedTabs.categoryModal.deleteError': 'カテゴリの削除に失敗しました',
  'savedTabs.categoryModal.deleteSelected': '選択中の親カテゴリを削除',
  'savedTabs.categoryModal.deleteSelectionMissing':
    '削除するカテゴリが選択されていません',
  'savedTabs.categoryModal.deleted': 'カテゴリ「{{name}}」を削除しました',
  'savedTabs.categoryModal.domainAssigned':
    'ドメイン {{domain}} を「{{categoryName}}」に追加しました',
  'savedTabs.categoryModal.domainRemoved':
    'ドメイン {{domain}} を「{{categoryName}}」から取り除きました',
  'savedTabs.categoryModal.domainsLabel': 'ドメイン選択',
  'savedTabs.categoryModal.domainsLabelUncategorized':
    'ドメイン選択（未割り当てドメインのみ表示）',
  'savedTabs.categoryModal.duplicateName':
    'カテゴリ名「{{name}}」は既に存在します',
  'savedTabs.categoryModal.invalid': 'カテゴリ名が無効です',
  'savedTabs.categoryModal.loadError': 'カテゴリの読み込みに失敗しました',
  'savedTabs.categoryModal.noDomains': '保存されたドメインがありません',
  'savedTabs.categoryModal.placeholder': '例: 仕事、趣味、学習',
  'savedTabs.categoryModal.selectLabel': '親カテゴリ選択',
  'savedTabs.categoryModal.selectPlaceholder':
    '作成済みのカテゴリを選択してドメインを管理',
  'savedTabs.categoryModal.title': '親カテゴリ管理',
  'savedTabs.categoryModal.toggleError': 'カテゴリの設定に失敗しました',
  'savedTabs.categoryModal.uncategorized': '未分類',
  'savedTabs.categoryModal.uncategorizedAria': '未分類のドメイン',
  'savedTabs.categoryModal.uncategorizedDirectEditError':
    '未分類カテゴリでは直接操作できません。カテゴリを選択してください。',
  'savedTabs.categoryModal.validation.empty':
    '新規親カテゴリ名を入力してください',
  'savedTabs.categoryModal.validation.maxLength':
    '新規親カテゴリ名は25文字以下にしてください',
  'savedTabs.accessibility.nounAction': '「{{target}}」の{{action}}',
  'savedTabs.accessibility.objectAction': '「{{target}}」を{{action}}',
  'savedTabs.accessibility.sortState': '「{{target}}」の並び順: {{sort}}',
  'savedTabs.collapse': '折りたたむ',
  'savedTabs.customProjects.createAction': '作成',
  'savedTabs.customProjects.createDialogTitle': '新規プロジェクト作成',
  'savedTabs.customProjects.createPlaceholder':
    '例: ウェブサイトリニューアル、ライブラリ調査',
  'savedTabs.customProjects.emptyDescription':
    '表示可能なプロジェクトがありません',
  'savedTabs.customProjects.emptyHint':
    '親カテゴリを作成するとプロジェクトとして表示されます',
  'savedTabs.customProjects.emptyTitle': 'プロジェクトがありません',
  'savedTabs.customProjects.nameLabel': 'プロジェクト名 *',
  'savedTabs.deleteAllConfirmDescription':
    '「{{categoryName}}」のタブをすべて削除します。この操作は元に戻せません。',
  'savedTabs.deleteAllConfirmDescriptionWithCount':
    '「{{categoryName}}」のタブ{{count}}件をすべて削除します。この操作は元に戻せません。',
  'savedTabs.deleteError': '削除に失敗しました',
  'savedTabs.deleteAllConfirmTitle': 'タブをすべて削除しますか？',
  'savedTabs.deleteAllDefaultWarning':
    'すべての項目を削除します。この操作は元に戻せません。',
  'savedTabs.deleteAllTabs': 'すべてのタブを削除',
  'savedTabs.deleteAllTitle': '{{itemName}}をすべて削除しますか？',
  'savedTabs.deletingAll': '削除中...',
  'savedTabs.domain.deleteAllItemName': 'このドメインのタブ',
  'savedTabs.domain.deleteAllWarning':
    'このドメインのすべてのタブを削除します。この操作は元に戻せません。',
  'savedTabs.domain.emptyManageCategoriesHint':
    'カテゴリを追加するにはカテゴリ管理から行ってください',
  'savedTabs.domain.hostless': 'ドメインなし（file:// など）',
  'savedTabs.domain.emptyNoTabs': 'このドメインにはタブがありません',
  'savedTabs.domainOrder.canceled': '並び替えをキャンセルしました',
  'savedTabs.domainOrder.updateError': 'ドメイン順序の更新に失敗しました',
  'savedTabs.domainOrder.updated': 'ドメインの順序を変更しました',
  'savedTabs.domainCountLabel': 'ドメイン数',
  'savedTabs.domainsCount': 'ドメイン:{{count}}',
  'savedTabs.domainsCountFiltered': 'ドメイン: 全{{total}}件中{{count}}件',
  'savedTabs.emptyDescription':
    'タブを右クリックして保存するか、拡張機能のアイコンをクリックしてください',
  'savedTabs.emptyState.academyCta': 'Academyで使い方を見る',
  'savedTabs.emptyState.saveAllOpenTabsCta': 'このウィンドウのタブをすべて保存',
  'savedTabs.emptyState.saveAllOpenTabsError': 'タブの保存に失敗しました',
  'savedTabs.emptyState.saveAllOpenTabsSaving': '保存中...',
  'savedTabs.emptyTitle': '保存されたタブはありません',
  'savedTabs.expand': '展開',
  'savedTabs.keywordModal.title': '「{{domain}}」の子カテゴリ管理',
  'savedTabs.keywords.activeCategoryLabel':
    '「{{name}}」子カテゴリのキーワード',
  'savedTabs.keywords.addAria': 'キーワードを追加',
  'savedTabs.keywords.addError':
    'キーワードを追加できませんでした。もう一度お試しください。',
  'savedTabs.keywords.autoAssignHint':
    'タイトルにキーワードが含まれていると自動的にこの子カテゴリに分類されます',
  'savedTabs.keywords.deleteAria': 'キーワードを削除',
  'savedTabs.keywords.deleteAriaWithName': 'キーワード {{name}} を削除',
  'savedTabs.keywords.duplicate': 'このキーワードは既に追加されています',
  'savedTabs.keywords.empty': 'キーワードがありません',
  'savedTabs.keywords.placeholder': '例: 技術、新機能、チュートリアル',
  'savedTabs.manageParentCategories': '親カテゴリ管理',
  'savedTabs.manageSubcategories': '子カテゴリ管理',
  'savedTabs.newProjectPlaceholder': '例: 仕事、調査、後で読む',
  'savedTabs.newProjectTitle': '新しいプロジェクトを追加',
  'savedTabs.openAllConfirmDescription':
    '{{count}}個以上のタブを開こうとしています。続行しますか？',
  'savedTabs.openAllConfirmDescriptionWithName':
    '「{{name}}」のタブ{{count}}件を開きます。続行しますか？',
  'savedTabs.openAllConfirmTitle': 'タブをすべて開きますか？',
  'savedTabs.openTabs.deleteAllWarning':
    '保存リストから今開いているタブをすべて削除します。この操作は元に戻せません。',
  'savedTabs.openTabs.title': '今開いているタブ',
  'savedTabs.project.deleteAllItemName': 'このプロジェクトのタブ',
  'savedTabs.project.deleteAllWarning':
    'このプロジェクト内のすべてのタブを削除します。この操作は元に戻せません。',
  'savedTabs.project.emptyDescription':
    '拡張機能アイコンからタブを保存するか、右クリックメニューから追加できます。',
  'savedTabs.project.emptyDragHint':
    '他のプロジェクトからタブをドラッグ&ドロップして追加することもできます。',
  'savedTabs.project.emptyTitle': 'このプロジェクトにはタブがありません。',
  'savedTabs.project.loadingTabs': 'タブを読み込み中...',
  'savedTabs.projectAdded': 'プロジェクト「{{name}}」を追加しました',
  'savedTabs.projectCard.dropToUncategorized':
    'タブをここにドロップして未分類に移動',
  'savedTabs.projectCard.uncategorizedArea': '未分類タブエリア',
  'savedTabs.projectCard.uncategorizedTitle': '未分類のタブ',
  'savedTabs.projectCategory.added': 'カテゴリ「{{name}}」を追加しました',
  'savedTabs.projectCategory.deleteAction': 'カテゴリを削除',
  'savedTabs.projectCategory.deleteAllWarning':
    '「{{categoryName}}」のタブをすべて削除します。この操作は元に戻せません。',
  'savedTabs.projectCategory.deleteWarning':
    'カテゴリを削除すると、このカテゴリに属するすべてのタブは未分類になります。',
  'savedTabs.projectCategory.deleted': 'カテゴリ「{{name}}」を削除しました',
  'savedTabs.projectCategory.emptyDropHint': 'ここにタブをドラッグして追加',
  'savedTabs.projectCategory.manage': 'カテゴリ管理',
  'savedTabs.projectCategory.maxLength':
    'カテゴリ名は200文字以内で入力してください',
  'savedTabs.projectCategory.orderUpdateError':
    'カテゴリの順序更新に失敗しました',
  'savedTabs.projectCategory.orderUpdated': 'カテゴリの順序を変更しました',
  'savedTabs.projectCategory.renameDescription':
    'カテゴリ「{{name}}」を編集できます',
  'savedTabs.projectCategory.renameLabel': 'カテゴリ名',
  'savedTabs.projectCategory.renamePlaceholder': '例: 開発資料、参考サイト',
  'savedTabs.projectCategory.renamed': 'カテゴリ名を変更しました',
  'savedTabs.projectCategory.required': 'カテゴリ名を入力してください',
  'savedTabs.projectCategory.title': 'カテゴリ管理',
  'savedTabs.projectManagement.autoAssignDescription':
    '新規保存されたタブが対象です。',
  'savedTabs.projectManagement.autoAssignLabel': '自動振り分けキーワード',
  'savedTabs.projectManagement.deleteAction': 'プロジェクトを削除',
  'savedTabs.projectManagement.deleteConfirmDescription':
    'プロジェクト「{{name}}」を削除しますか？この操作は元に戻せません。',
  'savedTabs.projectManagement.deleteConfirmHint':
    'このプロジェクトに含まれるすべてのタブとの紐付けも解除されます。',
  'savedTabs.projectManagement.keywordDomainDescription':
    'ドメインにキーワードが含まれていると、このプロジェクトに振り分けます',
  'savedTabs.projectManagement.keywordDomainLabel': 'ドメインキーワード',
  'savedTabs.projectManagement.keywordDomainPlaceholder': '例: github.com',
  'savedTabs.projectManagement.keywordTitleDescription':
    'タイトルにキーワードが含まれていると、このプロジェクトに振り分けます',
  'savedTabs.projectManagement.keywordTitleLabel': 'タイトルキーワード',
  'savedTabs.projectManagement.keywordTitlePlaceholder': '例: release',
  'savedTabs.projectManagement.keywordUrlDescription':
    'URL にキーワードが含まれていると、このプロジェクトに振り分けます',
  'savedTabs.projectManagement.keywordUrlLabel': 'URLキーワード',
  'savedTabs.projectManagement.keywordUrlPlaceholder': '例: docs',
  'savedTabs.projectManagement.nameLabel': 'プロジェクト名',
  'savedTabs.projectManagement.renameAction': '名前を変更',
  'savedTabs.projectManagement.renameError':
    'プロジェクト名の変更に失敗しました',
  'savedTabs.projectManagement.renamePlaceholder':
    '例: ウェブサイトリニューアル',
  'savedTabs.projectManagement.renamePrompt':
    '新しいプロジェクト名を入力してください',
  'savedTabs.projectManagement.renamed': 'プロジェクト名を変更しました',
  'savedTabs.projectManagement.title': '「{{name}}」の設定',
  'savedTabs.projectNameDuplicate': '同じプロジェクト名は追加できません',
  'savedTabs.projectNameMaxLength': 'プロジェクト名は50文字以下にしてください',
  'savedTabs.projectNameRequired': 'プロジェクト名を入力してください',
  'savedTabs.projects.createError': 'プロジェクトの作成に失敗しました',
  'savedTabs.projects.deleteError': 'プロジェクトの削除に失敗しました',
  'savedTabs.projects.deleted': 'プロジェクト「{{name}}」を削除しました',
  'savedTabs.projects.duplicateName':
    'プロジェクト名「{{name}}」は既に使用されています',
  'savedTabs.projects.keywordsUpdateError':
    'キーワード設定の更新に失敗しました',
  'savedTabs.projects.keywordsUpdated': 'キーワード設定を更新しました',
  'savedTabs.projects.orderUpdateError': 'プロジェクト順序の更新に失敗しました',
  'savedTabs.projects.refreshError':
    '最新の一覧を表示するにはページを再読み込みしてください。',
  'savedTabs.projects.orderUpdated': 'プロジェクトの順序を変更しました',
  'savedTabs.projectsCount': 'プロジェクト:{{count}}',
  'savedTabs.projectsCountFiltered': 'プロジェクト: 全{{total}}件中{{count}}件',
  'savedTabs.reorder.cancel': 'キャンセル',
  'savedTabs.reorder.cancelAria': '親カテゴリの並び替えをキャンセル',
  'savedTabs.reorder.confirm': '確定',
  'savedTabs.reorder.confirmAria': '親カテゴリの並び替えを確定',
  'savedTabs.reorder.disabled': '並び替えモード中',
  'savedTabs.scrollControls.bottom': '最下部へ移動',
  'savedTabs.scrollControls.nextChild': '下の子カテゴリへ移動',
  'savedTabs.scrollControls.nextDomain': '下のドメインへ移動',
  'savedTabs.scrollControls.nextParent': '下の親カテゴリへ移動',
  'savedTabs.scrollControls.nextProject': '下のプロジェクトへ移動',
  'savedTabs.scrollControls.previousChild': '上の子カテゴリへ移動',
  'savedTabs.scrollControls.previousDomain': '上のドメインへ移動',
  'savedTabs.scrollControls.previousParent': '上の親カテゴリへ移動',
  'savedTabs.scrollControls.previousProject': '上のプロジェクトへ移動',
  'savedTabs.scrollControls.top': '最上部へ移動',
  'savedTabs.searchClear': '検索をクリア',
  'savedTabs.searchCustomScope':
    'プロジェクト名が一致すると、そのプロジェクトのタブがすべて検索結果に含まれます。',
  'savedTabs.searchDomainScope':
    'ドメイン名または表示中の親カテゴリ名が一致すると、配下のタブがすべて検索結果に含まれます。',
  'savedTabs.searchNoResultsDescription':
    '「{{query}}」に一致する結果はありません。',
  'savedTabs.searchNoResultsTitle': '一致する結果がありません',
  'savedTabs.emptyCategoriesConfirm':
    '「{{name}}」を削除しますか？割り当てられたドメインはなく、保存したURLは削除されません。',
  'savedTabs.emptyCategoriesDescription':
    'ドメインが割り当てられていないカテゴリです。カテゴリを削除しても、保存したURLは削除されません。',
  'savedTabs.emptyCategoriesDeleteNotEmpty':
    'ドメインが割り当てられたため削除できませんでした。',
  'savedTabs.emptyCategoriesTitle': '空のカテゴリ',
  'savedTabs.searchPlaceholder': '検索',
  'savedTabs.semanticSearch.allScopes': 'すべてのカテゴリ',
  'savedTabs.semanticSearch.build': 'インデックスを作成',
  'savedTabs.semanticSearch.delete': 'インデックスを削除',
  'savedTabs.semanticSearch.enable': '意味検索を有効にする',
  'savedTabs.semanticSearch.error.changed':
    '操作中に保存済みタブまたはインデックスが更新されました。下の通常検索を使えます。必要に応じてインデックスを更新し、もう一度お試しください。',
  'savedTabs.semanticSearch.error.load':
    '意味検索のインデックスを読み込めませんでした。通常検索は引き続き使えます。',
  'savedTabs.semanticSearch.error.storage':
    'インデックスを保存または読み込みできませんでした。下の通常検索を使えます。空き容量を確認し、インデックスを作り直してください。',
  'savedTabs.semanticSearch.error.unavailable':
    'Ollama または選択中のモデルを利用できません。下の通常検索を使えます。Ollama の設定手順を確認してから、もう一度お試しください。',
  'savedTabs.semanticSearch.favorites': 'お気に入りのみ',
  'savedTabs.semanticSearch.indexPhase.building':
    '{{total}} 件中 {{indexed}} 件をインデックスに登録済み…',
  'savedTabs.semanticSearch.indexPhase.idle':
    '意味検索を使うにはインデックスを作成してください。',
  'savedTabs.semanticSearch.indexPhase.ready':
    '{{total}} 件中 {{indexed}} 件をインデックスに登録済みです。',
  'savedTabs.semanticSearch.indexPhase.stopped':
    '{{total}} 件中 {{indexed}} 件でインデックスの作成を停止しました。',
  'savedTabs.semanticSearch.loading': '意味検索を読み込んでいます…',
  'savedTabs.semanticSearch.mode': '検索モード',
  'savedTabs.semanticSearch.model': '埋め込みモデル',
  'savedTabs.semanticSearch.noResults':
    'この範囲で意味検索の結果はありません。',
  'savedTabs.semanticSearch.ordinary': '通常検索',
  'savedTabs.semanticSearch.privacy':
    'インデックスの作成時には、タブのタイトル、URL のパス、ドメインだけをこの端末の Ollama に送信します。意味検索を実行すると、検索語を Ollama に送信します。',
  'savedTabs.semanticSearch.progress': 'インデックスの進捗',
  'savedTabs.semanticSearch.queryHelp':
    '上の検索欄に覚えていることを入力し、意味検索を実行してください。',
  'savedTabs.semanticSearch.resultCount': '意味検索の結果（{{count}} 件）',
  'savedTabs.semanticSearch.results': '意味検索の結果',
  'savedTabs.semanticSearch.retry': '再試行',
  'savedTabs.semanticSearch.run': '意味検索を実行',
  'savedTabs.semanticSearch.scope': 'カテゴリ',
  'savedTabs.semanticSearch.searching': 'Ollama で検索しています…',
  'savedTabs.semanticSearch.semantic': '意味検索',
  'savedTabs.semanticSearch.settings': '意味検索の設定',
  'savedTabs.semanticSearch.setup': 'Ollama の設定手順',
  'savedTabs.semanticSearch.setupHelp':
    '動作確認済みの Ollama 0.40.15 に更新してください。Ollama を起動し、以下のコマンドで選択したモデルをインストールします。アクセスが拒否されたら、この画面の URL のスキームとホストを OLLAMA_ORIGINS に追加して Ollama を再起動します。その後、インデックスを作成してください。',
  'savedTabs.semanticSearch.size': 'インデックスの使用容量は {{size}} です。',
  'savedTabs.semanticSearch.stop': 'インデックスの作成を停止',
  'savedTabs.semanticSearch.update': 'インデックスを更新',
  'savedTabs.sort.asc': '保存日時の昇順',
  'savedTabs.sort.default': 'デフォルト',
  'savedTabs.sort.desc': '保存日時の降順',
  'savedTabs.sortableCategory.bulkDeleteDescription':
    '「{{name}}」のタブをすべて削除しますか？',
  'savedTabs.sortableCategory.bulkDeleteTitle': 'タブを削除',
  'savedTabs.sortableCategory.bulkOpenTitle': '複数タブを開く',
  'savedTabs.sortableCategory.tabCountLabel': 'タブ数',
  'savedTabs.subCategoryCountLabel': '子カテゴリ数',
  'savedTabs.subCategory.addPlaceholder': '例: ニュース、ブログ、コラム',
  'savedTabs.subCategory.addTitle': '新しい子カテゴリを追加',
  'savedTabs.subCategory.createError': 'カテゴリの追加に失敗しました',
  'savedTabs.subCategory.created': '新しいカテゴリ「{{name}}」を追加しました',
  'savedTabs.subCategory.deleteAria': 'カテゴリ {{name}} を削除',
  'savedTabs.subCategory.deleteConfirmHint':
    'この子カテゴリに属するすべてのタブは未分類になります',
  'savedTabs.subCategory.deleteConfirmTitle':
    '「{{name}}」子カテゴリを削除しますか？',
  'savedTabs.subCategory.deleteError': 'カテゴリの削除に失敗しました',
  'savedTabs.subCategory.deleteSelected': '選択中の子カテゴリを削除',
  'savedTabs.subCategory.deleted': 'カテゴリ「{{name}}」を削除しました',
  'savedTabs.subCategory.duplicateName': 'このカテゴリ名は既に存在しています',
  'savedTabs.subCategory.empty': 'このドメインには子カテゴリがありません。',
  'savedTabs.subCategory.keywordManagerTitle': '子カテゴリキーワード管理',
  'savedTabs.subCategory.rename': '子カテゴリ名を変更',
  'savedTabs.subCategory.renameError': 'カテゴリ名の変更に失敗しました',
  'savedTabs.subCategory.renameHint': 'Enter で保存、Escape でキャンセル',
  'savedTabs.subCategory.renamePrompt':
    '「{{name}}」の新しい子カテゴリ名を入力してください',
  'savedTabs.subCategory.renamed':
    'カテゴリ名を「{{before}}」から「{{after}}」に変更しました',
  'savedTabs.subCategory.reorderCanceled':
    '子カテゴリの並び替えをキャンセルしました',
  'savedTabs.subCategory.reorderUpdateError':
    '子カテゴリ順序の更新に失敗しました',
  'savedTabs.subCategory.reorderUpdated': '子カテゴリの順序を変更しました',
  'savedTabs.subCategory.selectLabel': '子カテゴリを選択',
  'savedTabs.subCategory.selectPlaceholder': '管理する子カテゴリを選択',
  'savedTabs.subCategory.titleKeywords': '「{{name}}」カテゴリのキーワード',
  'savedTabs.tab.addError': 'タブの追加に失敗しました',
  'savedTabs.tab.added': 'タブを追加しました',
  'savedTabs.tab.categoryClearedAlt':
    'タブのカテゴリを解除しました（Alt+クリック）',
  'savedTabs.tab.deleteError': 'タブの削除に失敗しました',
  'savedTabs.tab.deleted': 'タブを削除しました',
  'savedTabs.tab.moveBetweenProjectsError': 'タブの移動に失敗しました',
  'savedTabs.tab.moveError': 'タブの分類更新に失敗しました',
  'savedTabs.tab.movedBetweenProjects': 'タブを移動しました',
  'savedTabs.tab.movedToCategory': 'タブを「{{name}}」に移動しました',
  'savedTabs.tab.movedToUncategorized': 'タブを未分類に移動しました',
  'savedTabs.tab.orderUpdateError': 'タブの順序更新に失敗しました',
  'savedTabs.tab.orderUpdated': 'タブの順序を変更しました',
  'savedTabs.tabCount': 'タブ:{{count}}',
  'savedTabs.tabCountFiltered': 'タブ: 全{{total}}件中{{count}}件',
  'savedTabs.tabs.deletedCount': '{{count}}件のタブを削除しました',
  'savedTabs.uncategorized': '未分類',
  'savedTabs.uncategorizedDomainsTitle': '未分類のドメイン',
  'savedTabs.url.dragHandleAria': 'ドラッグしてタブ「{{name}}」を並べ替える',
  'savedTabs.url.deleteAria': 'タブを削除',
  'savedTabs.url.deleteAriaWithName': 'タブを削除: {{name}}',
  'savedTabs.url.openNow': '開いています',
  'savedTabs.url.deleteConfirmDescription':
    'このタブを削除します。この操作は元に戻せません。',
  'savedTabs.url.deleteConfirmTitle': 'タブを削除しますか？',
  'savedTabs.viewMode.changeError': '表示モードの切り替えに失敗しました',
  'savedTabs.viewMode.custom': 'カスタムモード',
  'savedTabs.viewMode.domain': 'ドメインモード',
  'savedTabs.viewMode.placeholder': '表示モード',
  'savedTabs.viewMode.selectPlaceholder': 'ドメインまたはカスタムモードを選択',
  'savedTabs.viewMode.tooltip': '表示モード切り替え',
  'theme.dark': 'ダークモード',
  'theme.light': 'ライトモード',
  'theme.system': 'システム設定',
  'theme.toggle': 'テーマの切り替え',
  'theme.user': 'ユーザー設定',
  'tool.status.approvalRequested': '承認待ち',
  'tool.status.approvalResponded': '応答済み',
  'tool.status.inputAvailable': '実行中',
  'tool.status.inputStreaming': '待機中',
  'tool.status.outputAvailable': '完了',
  'tool.status.outputDenied': '却下',
  'tool.status.outputError': 'エラー',
} as const satisfies Record<keyof typeof coreMessagesEn, string>

export { coreMessagesJa }
