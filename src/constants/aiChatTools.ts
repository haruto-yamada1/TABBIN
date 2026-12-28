type AiChatToolDefinition = {
  descriptionKey: string
  name: string
  titleKey: string
}

const AI_CHAT_TOOL_DEFINITIONS = [
  {
    descriptionKey: 'aiChat.tool.getCurrentDateTime.description',
    name: 'getCurrentDateTime',
    titleKey: 'aiChat.tool.getCurrentDateTime.title',
  },
  {
    descriptionKey: 'aiChat.tool.listSavedUrls.description',
    name: 'listSavedUrls',
    titleKey: 'aiChat.tool.listSavedUrls.title',
  },
  {
    descriptionKey: 'aiChat.tool.findUrlsByMonth.description',
    name: 'findUrlsByMonth',
    titleKey: 'aiChat.tool.findUrlsByMonth.title',
  },
  {
    descriptionKey: 'aiChat.tool.searchSavedUrls.description',
    name: 'searchSavedUrls',
    titleKey: 'aiChat.tool.searchSavedUrls.title',
  },
  {
    descriptionKey: 'aiChat.tool.generateSavedTabsAnalytics.description',
    name: 'generateSavedTabsAnalytics',
    titleKey: 'aiChat.tool.generateSavedTabsAnalytics.title',
  },
  {
    descriptionKey: 'aiChat.tool.inferUserInterests.description',
    name: 'inferUserInterests',
    titleKey: 'aiChat.tool.inferUserInterests.title',
  },
  {
    descriptionKey: 'aiChat.tool.listOrganizationTargets.description',
    name: 'listOrganizationTargets',
    titleKey: 'aiChat.tool.listOrganizationTargets.title',
  },
  {
    descriptionKey: 'aiChat.tool.proposeSavedTabsAction.description',
    name: 'proposeSavedTabsAction',
    titleKey: 'aiChat.tool.proposeSavedTabsAction.title',
  },
] as const satisfies readonly AiChatToolDefinition[]

type AiChatToolDefinitionEntry = (typeof AI_CHAT_TOOL_DEFINITIONS)[number]
type AiChatToolName = AiChatToolDefinitionEntry['name']

const AI_CHAT_TOOL_NAMES: readonly AiChatToolName[] =
  AI_CHAT_TOOL_DEFINITIONS.map((toolDefinition) => toolDefinition.name)

const getAiChatToolDefinition = (
  toolName: string,
): AiChatToolDefinition | undefined =>
  AI_CHAT_TOOL_DEFINITIONS.find(
    (toolDefinition) => toolDefinition.name === toolName,
  )

export type { AiChatToolDefinition, AiChatToolDefinitionEntry, AiChatToolName }
export { AI_CHAT_TOOL_DEFINITIONS, AI_CHAT_TOOL_NAMES, getAiChatToolDefinition }
