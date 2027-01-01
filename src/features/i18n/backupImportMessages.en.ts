const backupImportMessagesEn = {
  'options.importExport.importConcurrentChange':
    'Restore completed. Data was then updated in another view. Review the latest state.',
  'options.importExport.backupDetails': 'Backup details',
  'options.importExport.diffTitle': 'Changes to selected data',
  'options.importExport.restoreSections': 'Choose data to restore',
  'options.importExport.selectionHelp':
    'Unchecked sections keep their current data. Saved tabs and AI conversations are restored with all related records.',
  'options.importExport.diffCounts':
    'Add: {{added}} · Update: {{updated}} · Delete: {{deleted}}',
  'options.importExport.noChanges': 'No changes in the selected sections.',
  'options.importExport.diffPages': 'Change list pages',
  'options.importExport.previousPage': 'Previous',
  'options.importExport.nextPage': 'Next',
  'options.importExport.section.savedTabs': 'Saved tabs',
  'options.importExport.section.userSettings': 'Settings',
  'options.importExport.section.aiChat': 'AI chat history',
  'options.importExport.section.analyticsViews': 'Analytics views',
  'options.importExport.change.added': 'Add',
  'options.importExport.change.updated': 'Update',
  'options.importExport.change.deleted': 'Delete',
  'options.importExport.entity.urls': 'URL',
  'options.importExport.entity.collections': 'Collection',
  'options.importExport.entity.categories': 'Category',
  'options.importExport.entity.groups': 'Group',
  'options.importExport.entity.memberships': 'Tab placement',
  'options.importExport.entity.conversations': 'Conversation',
  'options.importExport.entity.messages': 'Message',
  'options.importExport.entity.userSettings': 'Setting',
  'options.importExport.entity.analyticsViews': 'Analytics view',
  'options.importExport.autoDeleteNoticeTitle':
    'URLs that will be due for auto delete right after import: {{count}}',
  'options.importExport.pauseAutoDelete': 'Turn off auto delete and import',
  'options.importExport.pauseAutoDeleteDescription':
    'Changes the auto delete period to "Do not auto delete". The URLs stay in your list and keep their original saved dates. If you turn auto delete back on in Scheduled tasks, URLs past the period will be due for deletion.',
  'options.importExport.keepAutoDeleteDescription':
    'Auto delete stays on, so these URLs leave your list right after import and move to the recovery list. You can restore up to {{max}} URLs for {{days}} days.',
  'options.importExport.autoDeletePaused':
    'Auto delete was turned off so the imported URLs stay in your list. You can turn it back on in Scheduled tasks.',
  'options.importExport.previewStale':
    'Data changed after the preview. Go back and select the file again to review the latest changes.',
} as const

export { backupImportMessagesEn }
