import { createOllamaLlmProvider } from '@/contexts/ai-chat/infrastructure/OllamaLlmProvider'

/** Ollama LLM Provider adapter を生成する composition 入口。 */
export const createAiChatLlmProvider = createOllamaLlmProvider
