import { streamProviderChat } from './chatStream';
import {
  ILlmProviderClient,
  LlmChatRequest,
  LlmChatResult,
  LlmModelInfo,
  LlmProviderType,
  LlmStreamChatRequest,
  LlmTestResult,
  RoleMapping,
} from './types';
import {
  createAiApiClient,
  ensureJsonObject,
  handleAiAxiosError,
  InvalidApiResponseError,
  validateHttpEndpoint,
} from './base';

export class OllamaClient implements ILlmProviderClient {
  readonly provider: LlmProviderType = 'ollama';
  readonly defaultEndpoint: string = 'http://localhost:11434';

  async testConnection(_apiKey: string, endpointUrl?: string): Promise<LlmTestResult> {
    const start = performance.now();

    try {
      const models = await this.listModels('', endpointUrl);
      const latencyMs = Math.round(performance.now() - start);

      if (models.length === 0) {
        return {
          success: false,
          error: {
            code: 'INVALID_RESPONSE',
            message: 'Connected to Ollama, but no models are installed at /api/tags.',
          },
        };
      }

      const defaultModel = models[0].id;
      const roleMapping = this.getDefaultRoleMapping(defaultModel, models);

      return {
        success: true,
        models,
        defaultModel,
        latencyMs,
        roleMapping,
      };
    } catch (err) {
      return handleAiAxiosError(err, 'Failed to connect to local Ollama runner');
    }
  }

  async listModels(_apiKey: string, endpointUrl?: string): Promise<LlmModelInfo[]> {
    const endpoint = validateHttpEndpoint(endpointUrl ?? this.defaultEndpoint);
    const client = createAiApiClient(endpoint);

    const response = await client.get('/api/tags');
    const payload = ensureJsonObject(response.data, 'Ollama');

    if (!Array.isArray(payload.models)) {
      throw new InvalidApiResponseError(
        'Endpoint did not return a valid Ollama /api/tags JSON payload.'
      );
    }

    return payload.models
      .filter((m: any) => m && (typeof m.name === 'string' || typeof m.model === 'string'))
      .map((m: any) => ({
        id: m.name || m.model,
        name: m.name || m.model,
        supportsVoice: false,
        description: m.details?.parameter_size
          ? `Local model (${m.details.parameter_size})`
          : 'Local Ollama model',
      }));
  }

  async sendChat(request: LlmChatRequest): Promise<LlmChatResult> {
    const start = performance.now();
    try {
      const endpoint = validateHttpEndpoint(request.endpointUrl ?? this.defaultEndpoint);
      const client = createAiApiClient(endpoint, {}, 120000);

      const response = await client.post('/api/chat', {
        model: request.model,
        messages: request.messages,
        stream: false,
      });

      const payload = ensureJsonObject(response.data, 'Ollama');
      const content = payload.message?.content;

      if (typeof content !== 'string' || content.trim().length === 0) {
        throw new InvalidApiResponseError('Ollama /api/chat returned empty message content.');
      }

      return {
        success: true,
        content,
        model: typeof payload.model === 'string' ? payload.model : request.model,
        latencyMs: Math.round(performance.now() - start),
      };
    } catch (err) {
      return handleAiAxiosError(err, 'Ollama chat request failed');
    }
  }

  async streamChat(request: LlmStreamChatRequest): Promise<LlmChatResult> {
    try {
      const endpoint = validateHttpEndpoint(request.endpointUrl ?? this.defaultEndpoint);
      return await streamProviderChat({
        endpoint,
        path: '/api/chat',
        headers: {},
        body: {
          model: request.model,
          messages: request.messages,
          stream: true,
        },
        model: request.model,
        providerLabel: 'Ollama',
        onDelta: request.onDelta,
        signal: request.signal,
        timeoutMs: 180000,
      });
    } catch (err) {
      return handleAiAxiosError(err, 'Ollama chat request failed');
    }
  }

  getDefaultRoleMapping(selectedModelId: string, _availableModels?: LlmModelInfo[]): RoleMapping {
    return {
      explanation: selectedModelId || 'Not configured',
      voicePartner: selectedModelId ? 'Local Whisper / Piper' : 'Not configured',
      voiceSupported: false,
    };
  }
}
