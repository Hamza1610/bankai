export type LlmProviderType = 'anthropic' | 'openai' | 'gemini' | 'ollama' | 'custom';

export interface LlmModelInfo {
  id: string;
  name: string;
  contextWindow?: number;
  supportsVoice: boolean;
  description?: string;
}

export interface RoleMapping {
  explanation: string;
  voicePartner: string;
  voiceSupported: boolean;
}

export interface LlmTestSuccess {
  success: true;
  models: LlmModelInfo[];
  defaultModel: string;
  latencyMs: number;
  roleMapping: RoleMapping;
}

export interface LlmTestFailure {
  success: false;
  error: {
    code:
      | 'INVALID_API_KEY'
      | 'NETWORK_ERROR'
      | 'ENDPOINT_UNREACHABLE'
      | 'RATE_LIMITED'
      | 'INVALID_RESPONSE'
      | 'UNKNOWN';
    message: string;
    details?: string;
  };
}

export type LlmTestResult = LlmTestSuccess | LlmTestFailure;

export interface LlmChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlmChatRequest {
  apiKey: string;
  model: string;
  messages: LlmChatMessage[];
  endpointUrl?: string;
  maxTokens?: number;
  temperature?: number;
}

export interface LlmStreamChatRequest extends LlmChatRequest {
  onDelta?: (delta: string, accumulated: string) => void;
  signal?: AbortSignal;
}

export interface LlmChatSuccess {
  success: true;
  content: string;
  model: string;
  latencyMs: number;
}

export type LlmChatResult = LlmChatSuccess | LlmTestFailure;

export interface ILlmProviderClient {
  readonly provider: LlmProviderType;
  readonly defaultEndpoint: string;

  testConnection(apiKey: string, endpointUrl?: string): Promise<LlmTestResult>;
  listModels(apiKey: string, endpointUrl?: string): Promise<LlmModelInfo[]>;
  getDefaultRoleMapping(selectedModelId: string, availableModels?: LlmModelInfo[]): RoleMapping;
  sendChat(request: LlmChatRequest): Promise<LlmChatResult>;
  streamChat(request: LlmStreamChatRequest): Promise<LlmChatResult>;
}
