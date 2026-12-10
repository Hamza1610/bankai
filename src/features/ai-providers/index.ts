import { ILlmProviderClient, LlmProviderType } from './types';
import { AnthropicClient } from './anthropic';
import { OpenAiClient } from './openai';
import { GeminiClient } from './gemini';
import { OllamaClient } from './ollama';
import { CustomClient } from './custom';

export * from './types';
export * from './base';
export * from './anthropic';
export * from './openai';
export * from './gemini';
export * from './ollama';
export * from './custom';

const clients: Record<LlmProviderType, ILlmProviderClient> = {
  anthropic: new AnthropicClient(),
  openai: new OpenAiClient(),
  gemini: new GeminiClient(),
  ollama: new OllamaClient(),
  custom: new CustomClient(),
};

export function getLlmProviderClient(provider: LlmProviderType): ILlmProviderClient {
  const client = clients[provider];
  if (!client) {
    throw new Error(`Unsupported LLM provider: ${provider}`);
  }
  return client;
}
