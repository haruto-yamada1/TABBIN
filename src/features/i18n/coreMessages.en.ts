const coreMessagesEn = {
  'aiChat.attachments.add': 'Attach files',
  'aiChat.attachments.contextTitle': 'Attachment contents:',
  'aiChat.attachments.defaultName': 'attachment',
  'aiChat.attachments.deleteAria': 'Delete {{filename}}',
  'aiChat.attachments.maxFileSize': 'Attachments must be 2 MB or smaller.',
  'aiChat.attachments.maxFiles': 'You can attach up to {{count}} files.',
  'aiChat.attachments.readError': 'Could not read the attachment.',
  'aiChat.attachments.unsupportedType':
    'Only text files and image files are supported.',
  'aiChat.attachments.unsupportedTypeDetail':
    '{{filename}} is not supported in the current AI chat ({{mediaType}}).',
  'aiChat.chatTitle': 'Chat',
  'aiChat.close': 'Close AI chat',
  'aiChat.copy.assistant': 'AI:',
  'aiChat.copy.attachments': 'Attachments:',
  'aiChat.copy.user': 'User:',
  'aiChat.copyConversation': 'Copy conversation',
  'aiChat.copyConversationError': 'Could not copy the conversation',
  'aiChat.copyConversationSuccess': 'Copied the conversation',
  'aiChat.deleteConversationAria': 'Delete {{title}}',
  'aiChat.deleteDescription': 'This action cannot be undone.',
  'aiChat.deleteTitle': 'Delete this conversation?',
  'aiChat.emptySelectModel': 'Select a model',
  'aiChat.history.clearSearch': 'Clear search',
  'aiChat.history.empty': 'No saved conversations yet',
  'aiChat.history.messageMatches': 'Matched messages: {{count}}',
  'aiChat.history.openSearchResultAria': 'Open conversation {{title}}',
  'aiChat.history.resumeHint': 'Resume from a saved conversation',
  'aiChat.history.roleAssistant': 'AI',
  'aiChat.history.roleUser': 'You',
  'aiChat.history.searchAria': 'Search conversation history',
  'aiChat.history.searchEmpty': 'No conversations match your search',
  'aiChat.history.searchPlaceholder': 'Search past conversations',
  'aiChat.history.startPrompt': 'Start a new conversation',
  'aiChat.history.titleMatched': 'Matched title',
  'aiChat.historyHint': 'Click to continue',
  'aiChat.historyLoadError':
    'Conversation history could not be loaded. Reload the page and try again.',
  'aiChat.historySaveError':
    'Your latest conversation changes could not be saved. Reload before continuing to avoid losing more changes.',
  'aiChat.historyTitle': 'Recent conversations',
  'aiChat.inputLabel': 'Ask AI',
  'aiChat.inputPlaceholder': 'Ask about your saved tabs',
  'aiChat.inputPlaceholderSelectModel':
    'Select an Ollama model in the lower-left corner',
  'aiChat.interests.categoryBias':
    'Categories such as {{categories}} stand out.',
  'aiChat.interests.categoryCountDescription':
    'Saved count by recently saved category',
  'aiChat.interests.categoryCountTitle': 'Saved count by category',
  'aiChat.interests.categoryShareDescription':
    'Share of recently saved categories',
  'aiChat.interests.categoryWeak': 'No strong category bias is visible yet.',
  'aiChat.interests.domainCountDescription':
    'Saved count by recently saved domain',
  'aiChat.interests.noDataSummary':
    'There is no saved data yet, so I cannot infer your interests.',
  'aiChat.interests.savedCountLabel': 'Saved count',
  'aiChat.interests.summary':
    'Based on your saved trends, interest is strongest around {{domainSummary}}, and {{categorySummary}}',
  'aiChat.interests.tentativeSummary':
    'There are only a few saved items so far, so it is still hard to infer a strong trend.',
  'aiChat.interests.topCategoriesTitle': 'Frequently saved categories',
  'aiChat.interests.topDomainsTitle': 'Frequently saved domains',
  'aiChat.interruptedResponse':
    'The previous response was interrupted. Send your message again if needed.',
  'aiChat.intro': 'Ask questions about your saved tabs.',
  'aiChat.modelListLoadError': 'Could not load the model list',
  'aiChat.modelSettingsSaveError': 'Could not save model settings',
  'aiChat.newConversation': 'New conversation',
  'aiChat.ollama.checkCommand':
    'Copy and paste the check command to verify the connection.',
  'aiChat.ollama.connectionError': 'Could not connect to Ollama.',
  'aiChat.ollama.connectionUrl': 'Connection URL:',
  'aiChat.ollama.copied': 'Copied',
  'aiChat.ollama.copy': 'Copy',
  'aiChat.ollama.copyCheckCommand': 'Copy check command',
  'aiChat.ollama.copyCommand': 'Copy command',
  'aiChat.ollama.copyError': 'Could not copy {{label}}',
  'aiChat.ollama.copySuccess': 'Copied {{label}}',
  'aiChat.ollama.copyValue': 'Copy value',
  'aiChat.ollama.downloadUrl': 'Download URL:',
  'aiChat.ollama.faq': 'FAQ:',
  'aiChat.ollama.forbiddenError':
    'Ollama denied access from the extension (403 Forbidden).',
  'aiChat.ollama.loadModels': 'Load models',
  'aiChat.ollama.loading': 'Loading...',
  'aiChat.ollama.loadingModelList': 'Loading model list...',
  'aiChat.ollama.mac.step1': 'Open Terminal from Spotlight search.',
  'aiChat.ollama.mac.step2': 'Copy and paste the following command.',
  'aiChat.ollama.mac.step3': 'Press the Return key.',
  'aiChat.ollama.mac.step4': 'Quit Ollama.app.',
  'aiChat.ollama.mac.step5': 'Launch Ollama.app again.',
  'aiChat.ollama.noModelsFound': 'No models found',
  'aiChat.ollama.notInstalledDownload':
    'If you have not installed Ollama yet, download it.',
  'aiChat.ollama.notInstalledStart':
    'If it is already installed, start Ollama.',
  'aiChat.ollama.selectModel': 'Select a model',
  'aiChat.ollama.setOrigins': 'Set OLLAMA_ORIGINS to the following value.',
  'aiChat.ollama.tagsUrl': 'Tags URL:',
  'aiChat.ollama.unknown.step1': 'Set OLLAMA_ORIGINS and then restart Ollama.',
  'aiChat.ollama.unknown.step2': 'The value is below.',
  'aiChat.ollama.win.step1':
    'Search for Environment Variables in the Windows start menu.',
  'aiChat.ollama.win.step2': 'Open Edit the system environment variables.',
  'aiChat.ollama.win.step3':
    'In the window that appears, select Environment Variables.',
  'aiChat.ollama.win.step4': 'Under User variables, select New.',
  'aiChat.ollama.win.step5': 'Enter OLLAMA_ORIGINS as the variable name.',
  'aiChat.ollama.win.step6': 'Enter the following value as the variable value.',
  'aiChat.ollama.win.step7': 'Save the setting and restart Ollama.',
  'aiChat.open': 'Open AI chat',
  'aiChat.pageAria': 'AI chat page',
  'aiChat.reasoning': 'Reasoning',
  'aiChat.resizeAria': 'Resize the AI chat width',
  'aiChat.responseError': 'Could not get a response from AI.',
  'aiChat.scrollLatest': 'Jump to latest message',
  'aiChat.shimmer': 'Assembling the answer...',
  'aiChat.sidebarAria': 'AI chat sidebar',
  'aiChat.sources.one': '{{count}} source',
  'aiChat.sources.other': '{{count}} sources',
  'aiChat.streaming.checkingTabs': '- Checking saved tabs.',
  'aiChat.streaming.receivedQuestion': '- Received question: {{prompt}}',
  'aiChat.streaming.toolsFollow':
    '- Tools and reasoning update after each completed step.',
  'aiChat.tool.findUrlsByMonth.description':
    'List tabs saved in the specified year and month. page/pageSize/sortDirection are configurable.',
  'aiChat.tool.findUrlsByMonth.title': 'Search tabs by month',
  'aiChat.tool.generateSavedTabsAnalytics.description':
    'Aggregate saved tabs by domain, category, project, and time series, then return chartSpecs. Prefer this when charts or analysis are requested.',
  'aiChat.tool.generateSavedTabsAnalytics.title': 'Saved tabs analytics',
  'aiChat.tool.getCurrentDateTime.description':
    'Get the current time. Use this before handling today, this month, days ago, or relative dates.',
  'aiChat.tool.getCurrentDateTime.title': 'Check current time',
  'aiChat.tool.inferUserInterests.description':
    'Estimate themes that may match your interests from saved trends.',
  'aiChat.tool.inferUserInterests.title': 'Infer interests',
  'aiChat.tool.listSavedUrls.description':
    'List currently saved tabs in order of saved time. page/pageSize/sortDirection are configurable.',
  'aiChat.tool.listSavedUrls.title': 'List saved tabs',
  'aiChat.tool.searchSavedUrls.description':
    'Search saved tabs by keyword. page/pageSize/sortDirection are configurable.',
  'aiChat.tool.searchSavedUrls.title': 'Search tabs by keyword',
  'aiChat.toolTrace.failureNote':
    'This tool call failed. A smaller model may have generated invalid arguments. Using a larger model or rephrasing your question may help.',
  'aiChat.toolTrace.hiddenToolCall':
    'Tool call data is not shown here. See the tool details below for the raw data.',
  'aiChat.toolTrace.rawData': 'Raw tool call data',
  'aiChat.toolTrace.running': 'Running {{title}}…',
  'aiChat.suggestion.favoriteContent':
    'What kinds of content do I save most often?',
  'aiChat.suggestion.recentTabs': 'Show me the tabs I added this month',
  'aiChat.suggestion.recommendation': 'Tell me what content I might like',
  'aiChat.systemPrompt.availableTools': 'Available tools',
  'aiChat.systemPrompt.availableToolsDescription':
    'Tool names and descriptions are listed here so you can easily include them in a system prompt.',
  'aiChat.systemPrompt.bodyLabel': 'System prompt body',
  'aiChat.systemPrompt.copySuffix': ' copy',
  'aiChat.systemPrompt.defaultName': 'Default',
  'aiChat.systemPrompt.defaultTemplate':
    'You are an assistant that answers only based on the tabs saved in TABBIN.\nDo not infer facts that are not present in the saved data.\nIf an answer includes inference, explicitly say "Based on your saved trends".\nWhen asked about months or periods, answer with as specific year and month as possible.\nIf asked what tabs are currently saved, first check with listSavedUrls.\nOnly say there are no saved tabs when the tool results or saved-tab summary are empty.\nWhen asked to organize saved tabs, read their IDs with listSavedUrls or searchSavedUrls, check project and category IDs with listOrganizationTargets, then use proposeSavedTabsAction. All tools are read-only; proposals run only after the user confirms a preview. Never claim an action has been executed. delete_urls deletes saved URLs from all projects globally, so propose it only when the user explicitly requests deletion. Duplicate canonical URLs are an integrity error; never propose automatic duplicate deletion.\nAnswer concisely in English.',
  'aiChat.systemPrompt.duplicate': 'Duplicate',
  'aiChat.systemPrompt.empty': 'No system prompts available',
  'aiChat.systemPrompt.inUse': 'In use',
  'aiChat.systemPrompt.listTitle': 'System prompts',
  'aiChat.systemPrompt.managerTitle': 'System prompt manager',
  'aiChat.systemPrompt.nameLabel': 'Prompt name',
  'aiChat.systemPrompt.new': 'New prompt',
  'aiChat.systemPrompt.openSettings': 'Open system prompt settings',
  'aiChat.systemPrompt.placeholder': 'Prompt',
  'aiChat.systemPrompt.save': 'Save',
  'aiChat.systemPrompt.saveError': 'Could not save the system prompts',
  'aiChat.systemPrompt.reloadRequired':
    'Saved prompts were reloaded. Review them before saving again.',
  'aiChat.systemPrompt.saving': 'Saving...',
  'aiChat.systemPrompt.select': 'Select a system prompt',
  'aiChat.systemPrompt.settingsTooltip': 'System prompt settings',
  'aiChat.systemPrompt.switchSaveError':
    'Could not save the system prompt change',
  'aiChat.systemPrompt.validation.duplicate':
    'You cannot save prompts with the same name.',
  'aiChat.systemPrompt.validation.empty':
    'Enter both a prompt name and system prompt body.',
  'aiChat.systemPrompt.validation.maxLength':
    'Prompt names must be within {{count}} characters.',
  'aiChat.toolsRun': 'Tools run',
  'analytics.aiSummary': 'This is an AI-generated analytics chart.',
  'analytics.canvasTitle': 'Analytics canvas',
  'analytics.chart.dailySavedTrend': 'Daily saved trend',
  'analytics.chart.descriptionAggregated': '{{count}} saved records aggregated',
  'analytics.chart.descriptionCompareMode':
    '{{count}} saved records compared by mode',
  'analytics.chart.monthlySavedTrend': 'Monthly saved trend',
  'analytics.chart.savedCountByCollection': 'Saved count by collection',
  'analytics.chart.savedCountByCollectionCategory':
    'Saved count by collection category',
  'analytics.chart.savedCountByDomain': 'Saved count by domain',
  'analytics.chart.savedCountByParentCategory':
    'Saved count by parent category',
  'analytics.chart.savedCountByProject': 'Saved count by project',
  'analytics.chart.savedCountByProjectCategory':
    'Saved count by project category',
  'analytics.chart.savedCountBySubCategory': 'Saved count by sub category',
  'analytics.chart.seriesCustomMode': 'Custom mode',
  'analytics.chart.seriesDomainMode': 'Domain mode',
  'analytics.chart.seriesSavedCount': 'Saved count',
  'analytics.chart.seriesShare': 'Share',
  'analytics.chart.weeklySavedTrend': 'Weekly saved trend',
  'analytics.chartType.area': 'Area chart',
  'analytics.chartType.bar': 'Bar chart',
  'analytics.chartType.line': 'Line chart',
  'analytics.chartType.pie': 'Pie chart',
  'analytics.chartType.radar': 'Radar',
  'analytics.chartTypeLabel': 'Chart type',
  'analytics.conditionsTitle': 'Analysis conditions',
  'analytics.deleteAllAria': 'Delete all tabs in this item',
  'analytics.deleteTabsError': 'Failed to delete the tabs',
  'analytics.deleteViewAria': 'Delete {{name}}',
  'analytics.drilldownCount': '{{count}} items',
  'analytics.drilldownEmpty': 'No matching saved tabs were found.',
  'analytics.drilldownTitle': 'Saved tabs in this item',
  'analytics.groupBy.domain': 'Domain',
  'analytics.groupBy.collection': 'Collection',
  'analytics.groupBy.collectionCategory': 'Collection category',
  'analytics.groupBy.collectionGroup': 'Collection group',
  'analytics.groupBy.parentCategory': 'Parent category',
  'analytics.groupBy.project': 'Project',
  'analytics.groupBy.subCategory': 'Sub category',
  'analytics.groupBy.timeRecent': 'Time series (recent)',
  'analytics.groupBy.timeTop': 'Time series (top counts)',
  'analytics.groupByLabel': 'Group by',
  'analytics.limitLabel': 'Top count',
  'analytics.collectionType.all': 'All collections',
  'analytics.collectionType.custom': 'Custom collections',
  'analytics.collectionType.domain': 'Domain collections',
  'analytics.collectionTypeLabel': 'Collection type',
  'analytics.metric.firstSaved': 'First saved URLs',
  'analytics.metric.lastSaved': 'Last saved activity',
  'analytics.metric.membershipAdded': 'Collection additions',
  'analytics.metricLabel': 'Metric',
  'analytics.open': 'Open',
  'analytics.openAllAria': 'Open all tabs in this item',
  'analytics.openAria': 'Open {{title}}',
  'analytics.saveView': 'Save',
  'analytics.savedViewsDescription':
    'Reuse saved analytics conditions from here.',
  'analytics.savedViewsEmpty': 'No saved analytics views yet.',
  'analytics.savedViewsTitle': 'Saved views',
  'analytics.summary': 'Created {{title}} from {{count}} saved records.',
  'analytics.uncategorized': 'Uncategorized',
  'analytics.loadError': 'Unable to load analytics data',
  'analytics.updateViewsError': 'Unable to update saved views',
  'analytics.viewName': 'View name',
  'analytics.viewNameDuplicate': 'A view with this name already exists',
  'analytics.viewNameRequired': 'Enter a view name',
  'background.aiChat.intent.interests': 'Infer saved-tab trends',
  'background.aiChat.intent.list': 'Review the list of saved tabs',
  'background.aiChat.intent.search': 'Search and summarize saved tabs',
  'background.aiChat.intent.time': 'Check timing and saved periods',
  'background.aiChat.none': 'None',
  'background.aiChat.ollama.macTitle': 'If you use Ollama.app on macOS:',
  'background.aiChat.ollama.setOriginsValue':
    'Set OLLAMA_ORIGINS to {{value}}.',
  'background.aiChat.reasoning.intentLabel': 'Question understanding:',
  'background.aiChat.reasoning.policyLabel': 'Answering approach:',
  'background.aiChat.reasoning.policyWithTools':
    'Answered using tool results as evidence from your saved tabs.',
  'background.aiChat.reasoning.policyWithoutTools':
    'Answered directly from the saved-tab summary context.',
  'background.aiChat.reasoning.referenceLabel': 'Reference scope:',
  'background.aiChat.reasoning.toolsLabel': 'Tools used:',
  'background.aiChat.recentTabs': 'Recently saved tabs:',
  'background.aiChat.savedTabsCount': 'Saved tabs: {{count}}',
  'background.aiChat.toolSummary.callReviewed':
    'Reviewed the tool call details.',
  'background.aiChat.toolSummary.fetchedCount': 'Reviewed {{count}} results.',
  'background.aiChat.toolSummary.fetchedWithTotal':
    'Retrieved {{count}} items. Total items: {{total}}.',
  'background.aiChat.toolSummary.resultRetrieved': 'Retrieved the result.',
  'changelog.heading': 'Release Notes',
  'common.cache': 'Cache',
  'common.cancel': 'Cancel',
  'common.no': 'No',
  'common.yes': 'Yes',
  'common.close': 'Close',
  'common.confirm': 'Confirm',
  'common.console': 'Console',
  'common.copy': 'Copy',
  'common.delete': 'Delete',
  'common.remove': 'Remove',
  'common.enterUrl': 'Enter URL...',
  'common.input': 'Input',
  'common.instructions': 'Instructions',
  'common.loading': 'Loading...',
  'common.loadingLabel': 'Loading',
  'common.manage': 'Manage',
  'common.modelContextUsage': 'Model context usage',
  'common.next': 'Next',
  'common.nextBranch': 'Next branch',
  'common.nextSlide': 'Next slide',
  'common.noConsoleOutput': 'No console output',
  'common.noDescription': 'No description',
  'common.noStackFrames': 'No stack frames',
  'common.open': 'Open',
  'common.output': 'Output',
  'common.parameters': 'Parameters',
  'common.pausePreview': 'Pause preview',
  'common.playPreview': 'Play preview',
  'common.preview': 'Preview',
  'common.previous': 'Previous',
  'common.previousBranch': 'Previous branch',
  'common.previousSlide': 'Previous slide',
  'common.reasoning': 'Reasoning',
  'common.requestBody': 'Request Body',
  'common.required': 'required',
  'common.reset': 'Reset',
  'common.response': 'Response',
  'common.result': 'Result',
  'common.searchMicrophones': 'Search microphones...',
  'common.stop': 'Stop',
  'common.submit': 'Submit',
  'common.thinking': 'Thinking...',
  'common.thoughtForFewSeconds': 'Thought for a few seconds',
  'common.thoughtForSeconds': 'Thought for {{count}} seconds',
  'common.togglePlan': 'Toggle plan',
  'common.toggleSidebar': 'Toggle Sidebar',
  'common.toggleValueVisibility': 'Toggle value visibility',
  'common.tools': 'Tools',
  'common.totalCost': 'Total cost',
  'common.undo': 'Undo',
  'common.uploadFiles': 'Upload files',
  'common.usedSources.one': 'Used {{count}} source',
  'common.usedSources.other': 'Used {{count}} sources',
  'language.english': 'English',
  'language.japanese': 'Japanese',
  'language.label': 'Display language',
  'language.system': 'System',
  'options.autoDelete.14days': '14 days',
  'options.autoDelete.180days': '6 months',
  'options.autoDelete.1day': '1 day',
  'options.autoDelete.1hour': '1 hour',
  'options.autoDelete.30days': '30 days',
  'options.autoDelete.365days': '1 year',
  'options.autoDelete.7days': '7 days',
  'options.autoDelete.allWindows': 'Open all tabs including other windows',
  'options.autoDelete.allWindowsDescription':
    'When enabled, the "Open all" button opens tabs in a new window.',
  'options.autoDelete.apply': 'Apply',
  'options.autoDelete.background': 'Open in background tabs',
  'options.autoDelete.confirmDeleteAll': 'Confirm before deleting all',
  'options.autoDelete.confirmDeleteAllDescription':
    'When enabled, a confirmation dialog appears before deleting all tabs in a category.',
  'options.autoDelete.confirmDeleteEach': 'Confirm before deleting tabs',
  'options.autoDelete.confirmDeleteEachDescription':
    'When enabled, a confirmation dialog appears before deleting a tab.',
  'options.autoDelete.confirmMessage':
    'Set auto-delete period to "{{periodLabel}}".\n\n{{warningMessage}}\n\nContinue?',
  'options.autoDelete.disabled': 'Disabled auto delete',
  'options.autoDelete.enabled': 'Set auto-delete period to "{{periodLabel}}"',
  'options.autoDelete.excludePinned': 'Exclude pinned tabs',
  'options.autoDelete.excludePinnedDescription':
    'When enabled, pinned tabs are excluded from saved tabs.',
  'options.autoDelete.externalDrop':
    'Delete automatically after dropping into another browser',
  'options.autoDelete.externalDropDescription':
    'When enabled, saved tabs are removed after you drag and drop them into another browser.',
  'options.autoDelete.openAfter':
    'Delete automatically after opening a saved tab',
  'options.autoDelete.focusExistingOpenTab':
    'Go to the already-open tab when a saved URL is already open',
  'options.autoDelete.focusExistingOpenTabDescription':
    'When enabled, a regular click on a saved tab switches to the existing tab with the same URL instead of creating a new one (this does not apply to modifier-key clicks or Open All). In that case the saved tab is not removed from the list. The "Open in background tabs" setting only applies when a new tab is created.',
  'options.autoDelete.openAfterDescription':
    'When enabled, a saved tab is removed from the list after you open it. When disabled, the tab stays in the list.',
  'options.autoDelete.periodLabel': 'Auto-delete period for tabs',
  'options.autoDelete.saveError': 'Failed to save settings',
  'options.autoDelete.saveInBackground': 'Open in background tabs',
  'options.autoDelete.saveInBackgroundDescription':
    'When enabled, saved tabs open in the background.',
  'options.autoDelete.savedTime': 'Show saved time',
  'options.autoDelete.savedTimeDescription':
    'When enabled, the saved date is shown in the saved tabs list.',
  'options.autoDelete.selectPlaceholder': 'Select an auto-delete period',
  'options.autoDelete.shorterWarning':
    'This shortens the current period and may move some tabs to recovery immediately.',
  'options.autoDelete.title': 'Auto delete',
  'options.autoDelete.validateWarning':
    'Tabs older than the selected period may move to recovery immediately.',
  'options.autoDelete.zero': 'Do not auto delete',
  'options.backupRestore': 'Backup & Restore',
  'options.behavior.description':
    'When enabled, tabs are opened in a new window.',
  'options.behaviorSettings': 'Tab behavior',
  'options.categories.addError': 'Could not add the category.',
  'options.categories.duplicate':
    'A category with the same name already exists.',
  'options.categories.validation.maxLength':
    'Category names must be 25 characters or fewer',
  'options.clickBehavior.allWindows': 'Save all tabs including other windows',
  'options.clickBehavior.currentTab': 'Save current tab',
  'options.clickBehavior.sameDomain': 'Save all tabs from the current domain',
  'options.clickBehavior.windowTabs': 'Save all tabs in the window',
  'options.clickBehaviorLabel': 'Click action',
  'options.clickBehaviorPlaceholder': 'Select click action',
  'options.color.accent': 'Accent background',
  'options.color.accentForeground': 'Accent text',
  'options.color.background': 'Background',
  'options.color.border': 'Border',
  'options.color.card': 'Card background',
  'options.color.cardForeground': 'Card text',
  'options.color.chart1': 'Chart 1',
  'options.color.chart2': 'Chart 2',
  'options.color.chart3': 'Chart 3',
  'options.color.chart4': 'Chart 4',
  'options.color.chart5': 'Chart 5',
  'options.color.destructive': 'Destructive background',
  'options.color.destructiveForeground': 'Destructive text',
  'options.color.foreground': 'Text',
  'options.color.hexPlaceholder': 'e.g. #FF5733, #3366CC',
  'options.color.input': 'Input background',
  'options.color.muted': 'Muted background',
  'options.color.mutedForeground': 'Sub text',
  'options.color.popover': 'Popover',
  'options.color.popoverForeground': 'Popover text',
  'options.color.primary': 'Primary background',
  'options.color.primaryForeground': 'Primary text',
  'options.color.resetError': 'Failed to reset color settings',
  'options.color.resetSuccess': 'Reset color settings',
  'options.color.ring': 'Ring',
  'options.color.secondary': 'Secondary background',
  'options.color.secondaryForeground': 'Secondary text',
  'options.color.sidebar': 'Sidebar background',
  'options.color.sidebarAccent': 'Sidebar accent background',
  'options.color.sidebarAccentForeground': 'Sidebar accent text',
  'options.color.sidebarBorder': 'Sidebar border',
  'options.color.sidebarForeground': 'Sidebar text',
  'options.color.sidebarPrimary': 'Sidebar primary background',
  'options.color.sidebarPrimaryForeground': 'Sidebar primary text',
  'options.color.sidebarRing': 'Sidebar ring',
  'options.contact': 'Contact',
  'options.contactDescription':
    'Google Forms is used. A Google account is required because image uploads are enabled.',
  'options.startupPage.title': 'Open TABBIN at startup',
  'options.startupPage.modeLabel': 'When the browser starts',
  'options.startupPage.off': 'Do not open TABBIN',
  'options.startupPage.background': 'Open in the background',
  'options.startupPage.foreground': 'Open in the foreground',
  'options.startupPage.pinLabel': 'Pin tabs opened at startup',
  'options.startupPage.pinDescription':
    'Applies only when TABBIN opens a new tab at startup.',
  'options.deletePolicy.title': 'Deletion policy',
  'options.deletePolicy.description':
    'How each operation deletes data: whether it asks for confirmation first, and whether it can be undone and for how long.',
  'options.deletePolicy.columnOperation': 'Operation',
  'options.deletePolicy.columnConfirmation': 'Confirmation',
  'options.deletePolicy.columnUndo': 'Undo',
  'options.deletePolicy.columnUndoWindow': 'Undo window',
  'options.deletePolicy.confirmAlways': 'Always shown',
  'options.deletePolicy.confirmBySettingOn': 'Shown (setting is on)',
  'options.deletePolicy.confirmBySettingOff': 'Not shown (setting is off)',
  'options.deletePolicy.confirmNone': 'Not shown',
  'options.deletePolicy.undoAvailable': 'Available',
  'options.deletePolicy.undoUnavailable': 'Not available',
  'options.deletePolicy.undoInScheduledTasks': 'Restore from Scheduled tasks',
  'options.deletePolicy.windowAutoDeleteRecovery':
    '{{days}} days from automatic deletion',
  'options.deletePolicy.windowWhileNotification':
    'While the notification is shown',
  'options.deletePolicy.windowPageOpen30Minutes':
    'Up to 30 minutes while the page stays open',
  'options.deletePolicy.windowNone': '-',
  'options.deletePolicy.rowDeleteOneUrl': 'Delete one saved URL',
  'options.deletePolicy.rowDeleteGroupUrls':
    'Delete a domain group or multiple saved URLs',
  'options.deletePolicy.rowRemoveFromProject':
    'Remove a URL from a custom project (the saved URL itself is kept)',
  'options.deletePolicy.rowRemoveAfterOpen':
    'Remove a saved URL after opening it',
  'options.deletePolicy.rowRemoveAfterExternalDrop':
    'Remove a saved URL after dragging it to another browser',
  'options.deletePolicy.rowDeleteProject': 'Delete a custom project',
  'options.deletePolicy.rowDeleteCategory':
    'Delete a category (parent, child, or subcategory)',
  'options.deletePolicy.rowAutoDelete': 'Automatic deletion of expired URLs',
  'options.deletePolicy.rowReviewReminderDelete':
    'Delete from the review reminder',
  'options.deletePolicy.rowAiActionDelete': 'Delete via an AI proposal',
  'options.deletePolicy.autoDeleteNote':
    'Automatic deletion runs only when a period is set in Scheduled tasks; it is off by default.',
  'options.excludePatterns.add': 'Add',
  'options.excludePatterns.empty': 'No exclude patterns',
  'options.excludePatterns.help':
    'Matching URLs are not saved and tabs are not closed.',
  'options.excludePatterns.label': 'URLs that should not be saved or closed',
  'options.excludePatterns.placeholder': 'e.g. chrome-extension://',
  'options.excludePatterns.removeAria': 'Remove exclude pattern {{pattern}}',
  'options.excludePatterns.title': 'Exclude settings',
  'options.fontSize.currentValue': 'Current value: {{value}}%',
  'options.fontSize.description': 'Adjust the font size used.',
  'options.fontSize.inputLabel': 'Font size percentage',
  'options.fontSize.rangeLabel': 'Font size slider',
  'options.importExport.back': 'Back',
  'options.importExport.cancel': 'Cancel',
  'options.importExport.confirmImport': 'Confirm Import',
  'options.importExport.dialogDescription':
    'Restore settings and tab data from a previously exported backup file.',
  'options.importExport.dialogTitle': 'Import settings and tab data',
  'options.importExport.dropActive': 'Drop the file here',
  'options.importExport.dropIdle': 'Drag and drop a JSON file',
  'options.importExport.export': 'Export settings and tab data',
  'options.importExport.exportError':
    'An error occurred while exporting settings and tab data',
  'options.importExport.exportSuccess':
    'Exported settings and tab data successfully',
  'options.importExport.exporting': 'Exporting...',
  'options.importExport.fileTooLarge':
    'The file is too large. Maximum size is {{maxSize}}.',
  'options.importExport.import': 'Import settings and tab data',
  'options.importExport.importError': 'Failed to import settings and tab data',
  'options.importExport.importFormatError':
    'The imported data format is invalid',
  'options.importExport.importing': 'Importing...',
  'options.importExport.invalidJson': 'Please select a JSON file',
  'options.importExport.previewAiChat': 'AI Chat History: {{hasAiChat}}',
  'options.importExport.previewAnalytics': 'Analytics Views: {{hasAnalytics}}',
  'options.importExport.previewCategoriesLabel': 'Categories',
  'options.importExport.previewDescription':
    'Review the data before importing.',
  'options.importExport.previewDomainsLabel': 'Domains',
  'options.importExport.previewProjectsLabel': 'Projects',
  'options.importExport.previewAiChatLabel': 'AI Chat History',
  'options.importExport.previewTimestampLabel': 'Backup Date',
  'options.importExport.previewTitle': 'Import Preview',
  'options.importExport.previewVersionLabel': 'Backup Version',
  'options.importExport.readError': 'Failed to read the file',
  'options.importExport.recoveryDescription':
    'Created {{createdAt}}. Available until {{expiresAt}}.',
  'options.importExport.recoveryRestore': 'Restore original data',
  'options.importExport.recoveryRestoreConfirmAction': 'Restore now',
  'options.importExport.recoveryRestoreConfirmDescription':
    'Replace the current data with this recovery point? A recovery point for the current data will be saved first.',
  'options.importExport.recoveryRestoreConfirmTitle':
    'Restore the data from before import?',
  'options.importExport.recoveryRestoreError':
    'Could not restore the original data',
  'options.importExport.recoveryRestoreSuccess': 'Restored the original data',
  'options.importExport.recoveryRestoring': 'Restoring...',
  'options.importExport.recoveryTitle': 'Recovery point available',
  'options.importExport.replaceDescription':
    'Only selected sections will be replaced. Review additions, updates and deletions before confirming. A recovery point is saved before import.',
  'options.importExport.replaceLabel': 'Warning',
  'options.importExport.replaceSuccess':
    'Restored selected data (version: {{version}}, created at: {{timestamp}}){{unresolved}}',
  'options.importExport.replaceWarning':
    'Only selected sections will be replaced. Review additions, updates and deletions before confirming. A recovery point is saved before import.',
  'options.importExport.scopeDescription':
    'Backups include saved URLs, categories, custom projects, analytics data, AI chat history, and AI settings.',
  'options.importExport.scopeTitle': 'Backup scope',
  'options.importExport.selectFile': 'Click to choose a file',
  'options.importExport.unsupportedFutureBackup':
    'This backup was created with a newer version and cannot be imported by this version.',
  'options.importExport.unsupportedLegacyBackup':
    'This backup format is not supported.',
  'options.importExport.unresolvedWarning':
    ' (Warning: {{count}} domains were missing URL records, so {{placeholderCount}} replacement URLs were generated)',
  'options.importExport.uploadTitle': 'Import settings and tab data',
  'options.ollama.baseUrlDescription':
    'Choose the local Ollama address. If localhost does not connect, try 127.0.0.1. Changes are saved automatically and used for model loading and chat.',
  'options.ollama.baseUrlLabel': 'Ollama connection URL',
  'options.ollama.title': 'Ollama connection',
  'options.persistenceRecovery.actionFailed':
    'The action could not be completed. Try again.',
  'options.persistenceRecovery.backup': 'Back up current data',
  'options.persistenceRecovery.backupPrivacy':
    'The emergency backup contains private URLs, titles, notes, and AI content. Store it securely.',
  'options.persistenceRecovery.copyDiagnostic': 'Copy error code',
  'options.persistenceRecovery.description':
    'Saved data could not be read. Existing data has not been deleted.',
  'options.persistenceRecovery.diagnostic': 'Error code',
  'options.persistenceRecovery.diskWriteFailed':
    'Writing data to browser storage failed.',
  'options.persistenceRecovery.preflightFailed':
    'Available browser storage could not be confirmed.',
  'options.persistenceRecovery.quotaExceeded':
    'There is not enough browser storage to complete the update.',
  'options.persistenceRecovery.recheck': 'Run checks and retry',
  'options.persistenceRecovery.retry': 'Retry',
  'options.persistenceRecovery.rescueDescription':
    'Export saved tabs for manual repair. The file contains private data and cannot be imported as a backup. Store it securely.',
  'options.persistenceRecovery.rescueExport': 'Export saved-tab recovery data',
  'options.persistenceRecovery.storageUnavailable':
    'Browser storage is currently unavailable.',
  'options.persistenceRecovery.title': 'Storage recovery required',
  'persistenceMigrationNotice.dismiss': 'Dismiss migration notice',
  'persistenceMigrationNotice.importExportLink': 'Open Import / Export',
  'persistenceMigrationNotice.title': 'Data storage was updated',
  'persistenceMigrationNotice.warning':
    'Backups created with older versions are no longer supported.',
  'options.previewColorCustomization': '(preview) Color customization',
  'options.previewColorCustomizationReset': 'Reset',
  'options.previewFontSizeCustomization': 'Font size',
  'options.related.periodicExecutionDescription':
    'The auto-delete period and review reminders are configured on the Scheduled tasks page.',
  'options.releaseNotes': 'Release Notes',
  'options.showRelativeSavedTime': 'Show relative saved time',
  'options.showOpenTabs': 'Show currently open tabs',
  'options.showOpenTabsDescription':
    'Show saved tabs that are currently open at the top of Domain mode and Custom mode.',
  'options.showSavedTime': 'Show saved time',
  'options.showSavedTimeDescription':
    'When enabled, the saved date is shown in the saved tabs list.',
  'options.title': 'Options',
  'options.toc.pageAccess': 'Page access',
  'options.toc.title': 'Contents',
  'periodicExecution.title': 'Scheduled tasks',
  'periodicExecution.description':
    'Set up review reminders and automatic cleanup for your saved tabs.',
  'periodicExecution.related.optionsDescription':
    'Tab behavior (such as deleting a tab after opening it), the Ollama connection, and Import / Export are configured in Options.',
  'periodicExecution.related.title': 'Related settings',
  'savedTabs.addProject': 'Add project',
  'savedTabs.category.dragHandleAria': 'Drag to reorder category "{{name}}"',
  'savedTabs.category.deleteAllItemName': 'domains in this category',
  'savedTabs.category.deleteAllWarning':
    'Delete all domains in this category. This action cannot be undone.',
  'savedTabs.categoryCardAria': 'Category: {{name}}',
  'savedTabs.categoryGroupAria': '{{name}} category group',
  'savedTabs.categoryManagement.addDomainLabel': 'Add a new domain',
  'savedTabs.categoryManagement.addDomainPlaceholder':
    'Select a domain to add to the category',
  'savedTabs.categoryManagement.addDomainTooltip':
    'Add the selected domain to this parent category',
  'savedTabs.categoryManagement.deleteAction': 'Delete parent category',
  'savedTabs.categoryManagement.deleteConfirmDescription':
    'Delete the parent category "{{name}}"? This action cannot be undone.',
  'savedTabs.categoryManagement.deleteConfirmDomains':
    'This category is linked to {{count}} domains. Deleting it also removes those associations.',
  'savedTabs.categoryManagement.nameLabel': 'Parent category name',
  'savedTabs.categoryManagement.noAvailableDomains':
    'There are no domains you can add.',
  'savedTabs.categoryManagement.registeredDomainsEmpty':
    'No registered domains',
  'savedTabs.categoryManagement.registeredDomainsLabel': 'Registered domains',
  'savedTabs.categoryManagement.removeDomainAria': 'Remove domain',
  'savedTabs.categoryManagement.removeDomainAriaWithName':
    'Remove domain {{name}}',
  'savedTabs.categoryManagement.renameAction': 'Rename parent category',
  'savedTabs.categoryManagement.renameError':
    'Failed to rename the parent category',
  'savedTabs.categoryManagement.renamePlaceholder':
    'e.g. Business tools, Tech information',
  'savedTabs.categoryManagement.renamePrompt':
    'Enter a new parent category name for "{{name}}"',
  'savedTabs.categoryManagement.renamed':
    'Renamed the parent category from "{{before}}" to "{{after}}"',
  'savedTabs.categoryManagement.reorderCanceled':
    'Canceled parent category reordering',
  'savedTabs.categoryManagement.reorderUpdateError':
    'Failed to update the parent category order',
  'savedTabs.categoryManagement.reorderUpdated':
    'Updated the parent category order',
  'savedTabs.categoryManagement.title': 'Manage parent category "{{name}}"',
  'savedTabs.categoryModal.allCategorized':
    'All domains are already categorized',
  'savedTabs.categoryModal.assignmentGuideAction': 'Assign domains',
  'savedTabs.categoryModal.assignmentGuideDescription':
    'Next, check the domains to assign in the domain list below. Assigned domains appear under this category in the Domain mode list, and the checks in this list show the current assignments.',
  'savedTabs.categoryModal.assignmentGuideTitle': 'Created "{{name}}"',
  'savedTabs.categoryModal.createAction': 'Create category',
  'savedTabs.categoryModal.createGuide':
    'After creating a category, assign domains to it from the domain list below. Assigned domains appear grouped under the category in the Domain mode list.',
  'savedTabs.categoryModal.belongsToCategory': 'Assigned category: {{name}}',
  'savedTabs.categoryModal.createError': 'Could not create the category',
  'savedTabs.categoryModal.createLabel': 'New parent category',
  'savedTabs.categoryModal.created': 'Created the category',
  'savedTabs.categoryModal.currentCategory':
    'Currently selected category: {{name}}',
  'savedTabs.categoryModal.deleteConfirmDescription':
    'Delete the parent category "{{name}}"? This action cannot be undone.',
  'savedTabs.categoryModal.deleteConfirmDomains':
    '{{count}} domains are assigned to this category. Deleting it also removes those assignments.',
  'savedTabs.categoryModal.deleteError': 'Could not delete the category',
  'savedTabs.categoryModal.deleteSelected':
    'Delete the selected parent category',
  'savedTabs.categoryModal.deleteSelectionMissing':
    'No category is selected for deletion',
  'savedTabs.categoryModal.deleted': 'Deleted "{{name}}"',
  'savedTabs.categoryModal.domainAssigned':
    'Added domain {{domain}} to "{{categoryName}}"',
  'savedTabs.categoryModal.domainRemoved':
    'Removed domain {{domain}} from "{{categoryName}}"',
  'savedTabs.categoryModal.domainsLabel': 'Domain selection',
  'savedTabs.categoryModal.domainsLabelUncategorized':
    'Domain selection (showing only unassigned domains)',
  'savedTabs.categoryModal.duplicateName':
    'A category named "{{name}}" already exists',
  'savedTabs.categoryModal.invalid': 'The category name is invalid',
  'savedTabs.categoryModal.loadError': 'Could not load the categories',
  'savedTabs.categoryModal.noDomains': 'There are no saved domains',
  'savedTabs.categoryModal.placeholder': 'e.g. Work, Hobby, Learning',
  'savedTabs.categoryModal.selectLabel': 'Select parent category',
  'savedTabs.categoryModal.selectPlaceholder':
    'Select a created category to manage domains',
  'savedTabs.categoryModal.title': 'Manage parent categories',
  'savedTabs.categoryModal.toggleError':
    'Could not update the category assignment',
  'savedTabs.categoryModal.uncategorized': 'Uncategorized',
  'savedTabs.categoryModal.uncategorizedAria': 'Uncategorized domain',
  'savedTabs.categoryModal.uncategorizedDirectEditError':
    'You cannot edit the uncategorized view directly. Select a category first.',
  'savedTabs.categoryModal.validation.empty':
    'Enter a new parent category name',
  'savedTabs.categoryModal.validation.maxLength':
    'Parent category names must be within 25 characters.',
  'savedTabs.accessibility.nounAction': '{{action}} for "{{target}}"',
  'savedTabs.accessibility.objectAction': '{{action}} "{{target}}"',
  'savedTabs.accessibility.sortState': 'Sort order for "{{target}}": {{sort}}',
  'savedTabs.collapse': 'Collapse',
  'savedTabs.customProjects.createAction': 'Create',
  'savedTabs.customProjects.createDialogTitle': 'Create a new project',
  'savedTabs.customProjects.createPlaceholder':
    'e.g. Website redesign, Library research',
  'savedTabs.customProjects.emptyDescription':
    'No projects are available to display',
  'savedTabs.customProjects.emptyHint':
    'Create a parent category to show it as a project',
  'savedTabs.customProjects.emptyTitle': 'No projects',
  'savedTabs.customProjects.nameLabel': 'Project name *',
  'savedTabs.deleteAllConfirmDescription':
    'Delete all tabs in "{{categoryName}}". This action cannot be undone.',
  'savedTabs.deleteAllConfirmDescriptionWithCount':
    'Delete all {{count}} tabs in "{{categoryName}}". This action cannot be undone.',
  'savedTabs.deleteError': 'Failed to delete',
  'savedTabs.deleteAllConfirmTitle': 'Delete all tabs?',
  'savedTabs.deleteAllDefaultWarning':
    'Delete all items. This action cannot be undone.',
  'savedTabs.deleteAllTabs': 'Delete all tabs',
  'savedTabs.deleteAllTitle': 'Delete all {{itemName}}?',
  'savedTabs.deletingAll': 'Deleting...',
  'savedTabs.domain.deleteAllWarning':
    'Delete all tabs in this domain. This action cannot be undone.',
  'savedTabs.domain.emptyManageCategoriesHint':
    'To add categories, use category management.',
  'savedTabs.domain.emptyNoTabs': 'This domain has no tabs',
  'savedTabs.domainOrder.canceled': 'Canceled reordering',
  'savedTabs.domainOrder.updateError': 'Failed to update the domain order',
  'savedTabs.domainOrder.updated': 'Updated the domain order',
  'savedTabs.domainCountLabel': 'Domains',
  'savedTabs.domainsCount': 'Domains:{{count}}',
  'savedTabs.domainsCountFiltered': 'Domains: {{count}} of {{total}}',
  'savedTabs.emptyDescription':
    'Right-click a tab to save it, or click the extension icon.',
  'savedTabs.emptyState.academyCta': 'Learn how to use TABBIN in Academy',
  'savedTabs.emptyState.saveAllOpenTabsCta': 'Save all tabs in this window',
  'savedTabs.emptyState.saveAllOpenTabsError': 'Failed to save the tabs',
  'savedTabs.emptyState.saveAllOpenTabsSaving': 'Saving...',
  'savedTabs.emptyTitle': 'No saved tabs',
  'savedTabs.expand': 'Expand',
  'savedTabs.keywordModal.title': 'Manage subcategories for "{{domain}}"',
  'savedTabs.keywords.activeCategoryLabel':
    'Keywords for the "{{name}}" subcategory',
  'savedTabs.keywords.addAria': 'Add keyword',
  'savedTabs.keywords.autoAssignHint':
    'If the title contains a keyword, it is automatically assigned to this subcategory.',
  'savedTabs.keywords.deleteAria': 'Delete keyword',
  'savedTabs.keywords.deleteAriaWithName': 'Delete keyword {{name}}',
  'savedTabs.keywords.duplicate': 'This keyword has already been added',
  'savedTabs.keywords.empty': 'No keywords',
  'savedTabs.keywords.placeholder': 'e.g. Tech, New features, Tutorial',
  'savedTabs.manageParentCategories': 'Manage parent categories',
  'savedTabs.manageSubcategories': 'Manage subcategories',
  'savedTabs.moreActions': 'More actions',
  'savedTabs.newProjectPlaceholder': 'e.g. Work, Research, Read later',
  'savedTabs.newProjectTitle': 'Add a new project',
  'savedTabs.openAllConfirmDescription':
    'You are about to open {{count}} or more tabs. Continue?',
  'savedTabs.openAllConfirmDescriptionWithName':
    'Open {{count}} tabs for "{{name}}". Continue?',
  'savedTabs.openAllConfirmTitle': 'Open all tabs?',
  'savedTabs.openTabs.deleteAllWarning':
    'Remove all currently open tabs from the saved list. This action cannot be undone.',
  'savedTabs.openTabs.title': 'Currently open tabs',
  'savedTabs.project.deleteAllItemName': 'tabs in this project',
  'savedTabs.project.deleteAllWarning':
    'Delete all tabs in this project. This action cannot be undone.',
  'savedTabs.project.emptyDescription':
    'Save tabs from the extension icon or add them from the context menu.',
  'savedTabs.project.emptyDragHint':
    'You can also drag and drop tabs from other projects.',
  'savedTabs.project.emptyTitle': 'This project has no tabs.',
  'savedTabs.project.loadingTabs': 'Loading tabs...',
  'savedTabs.projectAdded': 'Added project "{{name}}"',
  'savedTabs.projectCard.dropToUncategorized':
    'Drop tabs here to move them to uncategorized',
  'savedTabs.projectCard.uncategorizedArea': 'Uncategorized tabs area',
  'savedTabs.projectCard.uncategorizedTitle': 'Uncategorized tabs',
  'savedTabs.projectCategory.added': 'Added category "{{name}}"',
  'savedTabs.projectCategory.deleteAction': 'Delete category',
  'savedTabs.projectCategory.deleteAllWarning':
    'Delete all tabs in "{{categoryName}}". This action cannot be undone.',
  'savedTabs.projectCategory.deleteWarning':
    'Deleting this category makes all tabs in it uncategorized.',
  'savedTabs.projectCategory.deleted': 'Deleted category "{{name}}"',
  'savedTabs.projectCategory.manage': 'Manage category',
  'savedTabs.projectCategory.orderUpdateError':
    'Failed to update the category order',
  'savedTabs.projectCategory.orderUpdated': 'Updated the category order',
  'savedTabs.projectCategory.renameDescription':
    'You can edit the category "{{name}}".',
  'savedTabs.projectCategory.renameLabel': 'Category name',
  'savedTabs.projectCategory.renamePlaceholder':
    'e.g. Development resources, Reference sites',
  'savedTabs.projectCategory.renamed': 'Renamed the category',
  'savedTabs.projectCategory.required': 'Enter a category name',
  'savedTabs.projectCategory.title': 'Manage category',
  'savedTabs.projectManagement.autoAssignDescription':
    'Applies to newly saved tabs.',
  'savedTabs.projectManagement.autoAssignLabel': 'Auto-assignment keywords',
  'savedTabs.projectManagement.deleteAction': 'Delete project',
  'savedTabs.projectManagement.deleteConfirmDescription':
    'Delete the project "{{name}}"? This action cannot be undone.',
  'savedTabs.projectManagement.deleteConfirmHint':
    'All tab associations in this project will also be removed.',
  'savedTabs.projectManagement.keywordDomainDescription':
    'If the domain contains a keyword, assign it to this project.',
  'savedTabs.projectManagement.keywordDomainLabel': 'Domain keywords',
  'savedTabs.projectManagement.keywordDomainPlaceholder': 'e.g. github.com',
  'savedTabs.projectManagement.keywordTitleDescription':
    'If the title contains a keyword, assign it to this project.',
  'savedTabs.projectManagement.keywordTitleLabel': 'Title keywords',
  'savedTabs.projectManagement.keywordTitlePlaceholder': 'e.g. release',
  'savedTabs.projectManagement.keywordUrlDescription':
    'If the URL contains a keyword, assign it to this project.',
  'savedTabs.projectManagement.keywordUrlLabel': 'URL keywords',
  'savedTabs.projectManagement.keywordUrlPlaceholder': 'e.g. docs',
  'savedTabs.projectManagement.nameLabel': 'Project name',
  'savedTabs.projectManagement.renameAction': 'Rename',
  'savedTabs.projectManagement.renameError': 'Failed to rename the project',
  'savedTabs.projectManagement.renamePlaceholder': 'e.g. Website redesign',
  'savedTabs.projectManagement.renamePrompt': 'Enter a new project name',
  'savedTabs.projectManagement.renamed': 'Renamed the project',
  'savedTabs.projectManagement.title': 'Settings for "{{name}}"',
  'savedTabs.projectNameDuplicate':
    'You cannot add a project with the same name',
  'savedTabs.projectNameMaxLength':
    'Project names must be 50 characters or fewer',
  'savedTabs.projectNameRequired': 'Enter a project name',
  'savedTabs.projects.createError': 'Failed to create the project',
  'savedTabs.projects.deleteError': 'Failed to delete the project',
  'savedTabs.projects.deleted': 'Deleted project "{{name}}"',
  'savedTabs.projects.duplicateName':
    'The project name "{{name}}" is already in use',
  'savedTabs.projects.keywordsUpdateError': 'Failed to update keyword settings',
  'savedTabs.projects.keywordsUpdated': 'Updated keyword settings',
  'savedTabs.projects.orderUpdateError': 'Failed to update the project order',
  'savedTabs.projects.orderUpdated': 'Updated the project order',
  'savedTabs.projectsCount': 'Projects:{{count}}',
  'savedTabs.projectsCountFiltered': 'Projects: {{count}} of {{total}}',
  'savedTabs.reorder.cancel': 'Cancel',
  'savedTabs.reorder.cancelAria': 'Cancel parent category reordering',
  'savedTabs.reorder.confirm': 'Confirm',
  'savedTabs.reorder.confirmAria': 'Confirm parent category reordering',
  'savedTabs.reorder.disabled': 'Reorder mode active',
  'savedTabs.scrollControls.bottom': 'Scroll to bottom',
  'savedTabs.scrollControls.nextChild': 'Scroll to next child category',
  'savedTabs.scrollControls.nextDomain': 'Scroll to next domain',
  'savedTabs.scrollControls.nextParent': 'Scroll to next parent category',
  'savedTabs.scrollControls.nextProject': 'Scroll to next project',
  'savedTabs.scrollControls.previousChild': 'Scroll to previous child category',
  'savedTabs.scrollControls.previousDomain': 'Scroll to previous domain',
  'savedTabs.scrollControls.previousParent':
    'Scroll to previous parent category',
  'savedTabs.scrollControls.previousProject': 'Scroll to previous project',
  'savedTabs.scrollControls.top': 'Scroll to top',
  'savedTabs.searchClear': 'Clear search',
  'savedTabs.searchCustomScope':
    'Matching a project name includes all tabs in that project.',
  'savedTabs.searchDomainScope':
    'Matching a domain or visible parent category name includes all its tabs.',
  'savedTabs.searchNoResultsDescription':
    'No results match your search for "{{query}}".',
  'savedTabs.searchNoResultsTitle': 'No matching results',
  'savedTabs.emptyCategoriesConfirm':
    'Delete "{{name}}"? It has no domains assigned, and no saved URLs will be deleted.',
  'savedTabs.emptyCategoriesDescription':
    'These categories have no domains assigned. Deleting a category does not delete any saved URLs.',
  'savedTabs.emptyCategoriesDeleteNotEmpty':
    'This category now has assigned domains, so it was not deleted.',
  'savedTabs.emptyCategoriesTitle': 'Empty categories',
  'savedTabs.searchPlaceholder': 'Search',
  'savedTabs.semanticSearch.allScopes': 'All categories',
  'savedTabs.semanticSearch.build': 'Build index',
  'savedTabs.semanticSearch.delete': 'Delete index',
  'savedTabs.semanticSearch.enable': 'Enable semantic search',
  'savedTabs.semanticSearch.error.changed':
    'The saved tabs or index changed during the operation. Standard search is available below. Update the index if needed, then try again.',
  'savedTabs.semanticSearch.error.load':
    'Could not load the semantic search index. Standard search is still available.',
  'savedTabs.semanticSearch.error.storage':
    'The index could not be saved or read. Standard search is available below. Check available storage and try rebuilding the index.',
  'savedTabs.semanticSearch.error.unavailable':
    'Ollama or the selected model is unavailable. Standard search is available below. Check the Ollama setup and try again.',
  'savedTabs.semanticSearch.favorites': 'Favorites only',
  'savedTabs.semanticSearch.indexPhase.building':
    'Indexing {{indexed}} of {{total}}…',
  'savedTabs.semanticSearch.indexPhase.idle':
    'Build the index to use semantic search.',
  'savedTabs.semanticSearch.indexPhase.ready':
    'Indexed {{indexed}} of {{total}}.',
  'savedTabs.semanticSearch.indexPhase.stopped':
    'Indexing stopped at {{indexed}} of {{total}}.',
  'savedTabs.semanticSearch.loading': 'Loading semantic search…',
  'savedTabs.semanticSearch.mode': 'Search mode',
  'savedTabs.semanticSearch.model': 'Embedding model',
  'savedTabs.semanticSearch.noResults': 'No semantic results in this scope.',
  'savedTabs.semanticSearch.ordinary': 'Standard search',
  'savedTabs.semanticSearch.privacy':
    'Indexing sends only tab titles, URL paths and domains to Ollama on this device. Ollama receives the search phrase when you run a semantic search.',
  'savedTabs.semanticSearch.progress': 'Index progress',
  'savedTabs.semanticSearch.queryHelp':
    'Enter what you remember in the search box above, then run semantic search.',
  'savedTabs.semanticSearch.resultCount': 'Semantic results ({{count}})',
  'savedTabs.semanticSearch.results': 'Semantic results',
  'savedTabs.semanticSearch.retry': 'Retry',
  'savedTabs.semanticSearch.run': 'Run semantic search',
  'savedTabs.semanticSearch.scope': 'Category',
  'savedTabs.semanticSearch.searching': 'Searching with Ollama…',
  'savedTabs.semanticSearch.semantic': 'Semantic search',
  'savedTabs.semanticSearch.settings': 'Semantic search settings',
  'savedTabs.semanticSearch.setup': 'Ollama setup',
  'savedTabs.semanticSearch.setupHelp':
    'Use Ollama 0.40.15, the version tested with this feature. Start Ollama and run the command below to install the selected model. If Ollama denies access, add the exact extension origin (scheme and host from this page address) to OLLAMA_ORIGINS and restart Ollama. Then build the index.',
  'savedTabs.semanticSearch.size': 'Index uses {{size}}.',
  'savedTabs.semanticSearch.stop': 'Stop indexing',
  'savedTabs.semanticSearch.update': 'Update index',
  'savedTabs.sort.asc': 'Saved date ascending',
  'savedTabs.sort.default': 'Default',
  'savedTabs.sort.desc': 'Saved date descending',
  'savedTabs.sortableCategory.bulkDeleteDescription':
    'Delete all tabs in "{{name}}"?',
  'savedTabs.sortableCategory.bulkDeleteTitle': 'Delete tabs',
  'savedTabs.sortableCategory.bulkOpenTitle': 'Open multiple tabs',
  'savedTabs.sortableCategory.tabCountLabel': 'Tabs',
  'savedTabs.subCategoryCountLabel': 'Subcategories',
  'savedTabs.subCategory.addPlaceholder': 'e.g. News, Blog, Column',
  'savedTabs.subCategory.addTitle': 'Add a new subcategory',
  'savedTabs.subCategory.createError': 'Failed to add the category',
  'savedTabs.subCategory.created': 'Added a new category "{{name}}"',
  'savedTabs.subCategory.deleteAria': 'Delete category {{name}}',
  'savedTabs.subCategory.deleteConfirmHint':
    'All tabs in this subcategory will become uncategorized.',
  'savedTabs.subCategory.deleteConfirmTitle':
    'Delete the "{{name}}" subcategory?',
  'savedTabs.subCategory.deleteError': 'Failed to delete the category',
  'savedTabs.subCategory.deleteSelected': 'Delete the selected subcategory',
  'savedTabs.subCategory.deleted': 'Deleted category "{{name}}"',
  'savedTabs.subCategory.duplicateName': 'This category name already exists',
  'savedTabs.subCategory.empty': 'This domain has no subcategories.',
  'savedTabs.subCategory.keywordManagerTitle': 'Manage subcategory keywords',
  'savedTabs.subCategory.rename': 'Rename subcategory',
  'savedTabs.subCategory.renameError': 'Failed to rename the category',
  'savedTabs.subCategory.renameHint':
    'Press Enter to save, or Escape to cancel',
  'savedTabs.subCategory.renamePrompt':
    'Enter a new name for "{{name}}". After typing, blur or press Enter to save. Press Escape to cancel.',
  'savedTabs.subCategory.renamed':
    'Renamed the category from "{{before}}" to "{{after}}"',
  'savedTabs.subCategory.reorderCanceled': 'Canceled subcategory reordering',
  'savedTabs.subCategory.reorderUpdateError':
    'Failed to update the subcategory order',
  'savedTabs.subCategory.reorderUpdated': 'Updated the subcategory order',
  'savedTabs.subCategory.selectLabel': 'Select subcategory',
  'savedTabs.subCategory.selectPlaceholder': 'Select a subcategory to manage',
  'savedTabs.subCategory.titleKeywords': 'Keywords for "{{name}}"',
  'savedTabs.tab.addError': 'Failed to add the tab',
  'savedTabs.tab.added': 'Added the tab',
  'savedTabs.tab.categoryClearedAlt': 'Cleared the tab category (Alt+click)',
  'savedTabs.tab.deleteError': 'Failed to delete the tab',
  'savedTabs.tab.deleted': 'Deleted the tab',
  'savedTabs.tab.moveBetweenProjectsError': 'Failed to move the tab',
  'savedTabs.tab.moveError': 'Failed to update the tab category',
  'savedTabs.tab.movedBetweenProjects': 'Moved the tab',
  'savedTabs.tab.movedToCategory': 'Moved the tab to "{{name}}"',
  'savedTabs.tab.movedToUncategorized': 'Moved the tab to uncategorized',
  'savedTabs.tab.orderUpdateError': 'Failed to update the tab order',
  'savedTabs.tab.orderUpdated': 'Updated the tab order',
  'savedTabs.tabCount': 'Tabs:{{count}}',
  'savedTabs.tabCountFiltered': 'Tabs: {{count}} of {{total}}',
  'savedTabs.tabs.deletedCount': 'Deleted {{count}} tabs',
  'savedTabs.uncategorized': 'Uncategorized',
  'savedTabs.uncategorizedDomainsTitle': 'Uncategorized domains',
  'savedTabs.url.dragHandleAria': 'Drag to reorder tab "{{name}}"',
  'savedTabs.url.deleteAria': 'Delete tab',
  'savedTabs.url.deleteAriaWithName': 'Delete tab: {{name}}',
  'savedTabs.url.openNow': 'Open now',
  'savedTabs.url.deleteConfirmDescription':
    'Delete this tab. This action cannot be undone.',
  'savedTabs.url.deleteConfirmTitle': 'Delete this tab?',
  'savedTabs.viewMode.changeError': 'Failed to switch the view mode',
  'savedTabs.viewMode.custom': 'Custom mode',
  'savedTabs.viewMode.domain': 'Domain mode',
  'savedTabs.viewMode.placeholder': 'View mode',
  'savedTabs.viewMode.selectPlaceholder': 'Select domain or custom mode',
  'savedTabs.viewMode.tooltip': 'Switch view mode',
  'theme.dark': 'Dark mode',
  'theme.light': 'Light mode',
  'theme.system': 'System setting',
  'theme.toggle': 'Toggle theme',
  'theme.user': 'User setting',
  'tool.status.approvalRequested': 'Awaiting Approval',
  'tool.status.approvalResponded': 'Responded',
  'tool.status.inputAvailable': 'Running',
  'tool.status.inputStreaming': 'Pending',
  'tool.status.outputAvailable': 'Completed',
  'tool.status.outputDenied': 'Denied',
  'tool.status.outputError': 'Error',
} as const

export { coreMessagesEn }
