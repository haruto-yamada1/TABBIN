const backupExportMessagesEn = {
  'options.importExport.exportSizeLimit':
    'Maximum backup file size: {{maxSize}}.',
  'options.importExport.exportPreviewTitle': 'Export Preview',
  'options.importExport.exportPreviewDescription':
    'Choose what to include in the JSON backup. Only the data captured when this preview opened will be exported.',
  'options.importExport.preparingExport': 'Preparing backup preview...',
  'options.importExport.exportSections': 'Choose data to export',
  'options.importExport.exportCollections': 'Domains and projects to include',
  'options.importExport.exportSharedUrls':
    'A URL remains included if it also belongs to another selected domain or project.',
  'options.importExport.exportUncollected':
    'URLs without a domain or project ({{count}})',
  'options.importExport.exportCollectionPages': 'Domain and project pages',
  'options.importExport.exportCounts': 'Records in the selected backup',
  'options.importExport.exportPrivacy':
    'Selected data includes full URLs, titles, notes and, when selected, AI content and settings. Check for private information before sharing. Nothing is uploaded.',
  'options.importExport.exportPartialWarning':
    'Unselected data is empty in the file; unselected settings use defaults. When restoring a partial backup, select only the sections you intend to replace. A selected saved-tabs section replaces all current saved tabs.',
  'options.importExport.confirmExport': 'Download JSON backup',
  'options.importExport.omittedTitle':
    'Items over the size limit that will not be exported: {{count}}',
  'options.importExport.omittedDescription':
    'These items stay in your current data. If you later restore saved tabs or AI chat history from this backup, they will be missing from the restored data.',
  'options.importExport.omittedList': 'Items left out of the backup',
  'options.importExport.omittedPages': 'Left-out item pages',
  'options.importExport.omitted.url':
    'Tab left out: the URL is too long (limit {{limit}})',
  'options.importExport.omitted.title':
    'Tab left out: the title is too long (limit {{limit}})',
  'options.importExport.omitted.favIcon':
    'Only the site icon is left out (limit {{limit}})',
  'options.importExport.omitted.notes':
    'Only the note is left out (limit {{limit}})',
  'options.importExport.omitted.attachment':
    'Attachment left out (limit {{limit}} each)',
  'options.importExport.omitted.attachmentTotal':
    'Attachment left out (limit {{limit}} in total; newer chats are kept first)',
  'options.importExport.omitted.toolTrace':
    'AI tool record left out (limit {{limit}} each)',
  'options.importExport.omitted.toolTraceTotal':
    'AI tool record left out (limit {{limit}} in total; newer chats are kept first)',
  'options.importExport.exportLimitExceeded':
    'Export stopped because a limit was exceeded: {{item}} (current {{actual}}, limit {{limit}}).',
  'options.importExport.limit.attachments': 'Number of attachments',
  'options.importExport.limit.attachmentsPerMessage': 'Attachments per message',
  'options.importExport.limit.chartDataPoints': 'Total chart data points',
  'options.importExport.limit.chartDataPointsPerChart':
    'Data points in one chart',
  'options.importExport.limit.keywordBytes': 'Length of a category keyword',
  'options.importExport.limit.keywordsPerEntity': 'Keywords in one category',
  'options.importExport.limit.messageContentBytes': 'Length of a chat message',
  'options.importExport.limit.messagesPerConversation': 'Messages in one chat',
  'options.importExport.limit.nameBytes':
    'Length of a project, category, or group name',
  'options.importExport.limit.serializedBytes': 'Backup file size',
  'options.importExport.limit.toolTraces': 'Number of AI tool records',
} as const

export { backupExportMessagesEn }
