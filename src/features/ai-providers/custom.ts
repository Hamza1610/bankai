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

export class CustomClient implements ILlmProviderClient {
  readonly provider: LlmProviderType = 'custom';
  readonly defaultEndpoint: string = 'http://localhost:8000/v1';

  async testConnection(apiKey: string, endpointUrl?: string): Promise<LlmTestResult> {
    const start = performance.now();

    try {
      const models = await this.listModels(apiKey, endpointUrl);
      const latencyMs = Math.round(performance.now() - start);

      if (models.length === 0) {
        return {
          success: false,
          error: {
            code: 'INVALID_RESPONSE',
            message: 'Custom endpoint responded, but /models returned zero available models.',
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
      return handleAiAxiosError(err, 'Failed to connect to custom API endpoint');
    }
  }

  async listModels(apiKey: string, endpointUrl?: string): Promise<LlmModelInfo[]> {
    const endpoint = validateHttpEndpoint(endpointUrl ?? this.defaultEndpoint);
    const headers: Record<string, string> = {};
    if (apiKey && apiKey.trim().length > 0) {
      headers['Authorization'] = `Bearer ${apiKey.trim()}`;
    }

    const client = createAiApiClient(endpoint, headers);
    const response = await client.get('/models');
    const payload = ensureJsonObject(response.data, 'Custom endpoint');

    const rawList = Array.isArray(payload.data)
      ? payload.data
      : Array.isArray(payload.models)
      ? payload.models
      : null;

    if (!rawList) {
      throw new InvalidApiResponseError(
        'Custom endpoint /models did not return a valid "data" or "models" JSON array.'
      );
    }

    return rawList
      .map((m: any) => {
        const id = typeof m === 'string' ? m : m?.id || m?.name;
        if (typeof id !== 'string' || id.length === 0) return null;
        const lower = id.toLowerCase();
        const isVoice = lower.includes('realtime') || lower.includes('audio');
        return {
          id,
          name: typeof m === 'object' && m?.name ? m.name : id,
          supportsVoice: isVoice,
          description: 'OpenAI-compatible endpoint model',
        } as LlmModelInfo;
      })
      .filter((m: LlmModelInfo | null): m is LlmModelInfo => m !== null);
  }

  async sendChat(request: LlmChatRequest): Promise<LlmChatResult> {
    const start = performance.now();
    try {
      const endpoint = validateHttpEndpoint(request.endpointUrl ?? this.defaultEndpoint);
      const headers: Record<string, string> = {};
      if (request.apiKey && request.apiKey.trim().length > 0) {
        headers['Authorization'] = `Bearer ${request.apiKey.trim()}`;
      }

      const client = createAiApiClient(endpoint, headers, 120000);
      const response = await client.post('/chat/completions', {
        model: request.model,
        messages: request.messages,
        max_tokens: request.maxTokens ?? 2048,
      });

      const payload = ensureJsonObject(response.data, 'Custom endpoint');
      const content = payload.choices?.[0]?.message?.content;

      if (typeof content !== 'string' || content.trim().length === 0) {
        throw new InvalidApiResponseError(
          'Custom endpoint /chat/completions did not return valid message content.'
        );
      }

      return {
        success: true,
        content,
        model: typeof payload.model === 'string' ? payload.model : request.model,
        latencyMs: Math.round(performance.now() - start),
      };
    } catch (err) {
      return handleAiAxiosError(err, 'Custom endpoint chat request failed');
    }
  }

  async streamChat(request: LlmStreamChatRequest): Promise<LlmChatResult> {
    try {
      const endpoint = validateHttpEndpoint(request.endpointUrl ?? this.defaultEndpoint);
      const headers: Record<string, string> = {};
      if (request.apiKey && request.apiKey.trim().length > 0) {
        headers.Authorization = `Bearer ${request.apiKey.trim()}`;
      }
      return await streamProviderChat({
        endpoint,
        path: '/chat/completions',
        headers,
        body: {
          model: request.model,
          messages: request.messages,
          max_tokens: request.maxTokens ?? 2048,
          stream: true,
        },
        model: request.model,
        providerLabel: 'Custom endpoint',
        onDelta: request.onDelta,
        signal: request.signal,
        timeoutMs: 180000,
      });
    } catch (err) {
      return handleAiAxiosError(err, 'Custom endpoint chat request failed');
    }
  }

  getDefaultRoleMapping(selectedModelId: string, availableModels?: LlmModelInfo[]): RoleMapping {
    if (!selectedModelId) {
      return {
        explanation: 'Not configured',
        voicePartner: 'Not configured',
        voiceSupported: false,
      };
    }

    const matched = availableModels?.find((m) => m.id === selectedModelId);
    const voiceSupported = Boolean(matched?.supportsVoice);

    return {
      explanation: selectedModelId,
      voicePartner: voiceSupported ? selectedModelId : 'External / Custom TTS',
      voiceSupported,
    };
  }
}
