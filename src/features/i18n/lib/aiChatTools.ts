import {
  AI_CHAT_TOOL_DEFINITIONS,
  getAiChatToolDefinition,
} from '@/constants/aiChatTools'
import { getMessage } from '@/features/i18n/lib/language'
import type { AppLanguage } from '@/features/i18n/messages'

const getAiChatToolTitle = (
  language: AppLanguage,
  toolName: string,
): string => {
  const toolDefinition = getAiChatToolDefinition(toolName)
  if (!toolDefinition) {
    return toolName
  }
  return getMessage(language, toolDefinition.titleKey, toolName)
}

const getAiChatToolDescription = (
  language: AppLanguage,
  toolName: string,
): string => {
  const toolDefinition = getAiChatToolDefinition(toolName)
  if (!toolDefinition) {
    return toolName
  }
  return getMessage(language, toolDefinition.descriptionKey, toolName)
}

type ResolvedAiChatToolDefinition = {
  description: string
  name: string
  title: string
}

const getAiChatToolDefinitions = (
  language: AppLanguage,
): readonly ResolvedAiChatToolDefinition[] =>
  AI_CHAT_TOOL_DEFINITIONS.map((toolDefinition) => ({
    description: getMessage(
      language,
      toolDefinition.descriptionKey,
      toolDefinition.name,
    ),
    name: toolDefinition.name,
    title: getMessage(language, toolDefinition.titleKey, toolDefinition.name),
  }))

export {
  getAiChatToolDefinitions,
  getAiChatToolDescription,
  getAiChatToolTitle,
}
export type { ResolvedAiChatToolDefinition }
