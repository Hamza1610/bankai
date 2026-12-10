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

export class OpenAiClient implements ILlmProviderClient {
  readonly provider: LlmProviderType = 'openai';
  readonly defaultEndpoint: string = 'https://api.openai.com/v1';

  async testConnection(apiKey: string, endpointUrl?: string): Promise<LlmTestResult> {
    if (!apiKey || apiKey.trim().length === 0) {
      return {
        success: false,
        error: {
          code: 'INVALID_API_KEY',
          message: 'OpenAI API key is required.',
        },
      };
    }

    const start = performance.now();
    try {
      const models = await this.listModels(apiKey, endpointUrl);
      const latencyMs = Math.round(performance.now() - start);

      if (models.length === 0) {
        return {
          success: false,
          error: {
            code: 'INVALID_RESPONSE',
            message: 'OpenAI API responded, but returned zero compatible models.',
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
      return handleAiAxiosError(err, 'Failed to connect to OpenAI API');
    }
  }

  async listModels(apiKey: string, endpointUrl?: string): Promise<LlmModelInfo[]> {
    const endpoint = validateHttpEndpoint(endpointUrl ?? this.defaultEndpoint);
    const client = createAiApiClient(endpoint, {
      Authorization: `Bearer ${apiKey.trim()}`,
    });

    const response = await client.get('/models');
    const payload = ensureJsonObject(response.data, 'OpenAI');

    if (!Array.isArray(payload.data)) {
      throw new InvalidApiResponseError(
        'OpenAI /models response did not include a valid "data" model array.'
      );
    }

    const parsedModels: LlmModelInfo[] = payload.data
      .filter((m: any) => {
        if (!m || typeof m.id !== 'string' || m.id.length === 0) return false;
        const id = m.id.toLowerCase();
        const isChatOrReasoning =
          id.startsWith('gpt-') ||
          id.startsWith('o1') ||
          id.startsWith('o3') ||
          id.startsWith('o4') ||
          id.includes('chatgpt');
        const isUtilityOnly =
          id.includes('moderation') ||
          id.includes('dall-e') ||
          id.includes('embedding') ||
          id.includes('tts') ||
          id.includes('whisper');
        return isChatOrReasoning && !isUtilityOnly;
      })
      .map((m: any) => {
        const lower = m.id.toLowerCase();
        const isVoice = lower.includes('realtime') || lower.includes('audio');
        return {
          id: m.id,
          name: m.id,
          supportsVoice: isVoice,
          description: isVoice ? 'Native realtime audio model' : 'Chat and reasoning model',
        };
      });

    parsedModels.sort((a, b) => {
      if (a.id === 'gpt-4o') return -1;
      if (b.id === 'gpt-4o') return 1;
      return a.id.localeCompare(b.id);
    });

    return parsedModels;
  }

  async sendChat(request: LlmChatRequest): Promise<LlmChatResult> {
    if (!request.apiKey || request.apiKey.trim().length === 0) {
      return {
        success: false,
        error: {
          code: 'INVALID_API_KEY',
          message: 'OpenAI API key is required.',
        },
      };
    }

    const start = performance.now();
    try {
      const endpoint = validateHttpEndpoint(request.endpointUrl ?? this.defaultEndpoint);
      const client = createAiApiClient(
        endpoint,
        {
          Authorization: `Bearer ${request.apiKey.trim()}`,
        },
        60000
      );

      const body: Record<string, any> = {
        model: request.model,
        messages: request.messages,
        max_tokens: request.maxTokens ?? 2048,
      };
      if (typeof request.temperature === 'number') {
        body.temperature = request.temperature;
      }

      const response = await client.post('/chat/completions', body);
      const payload = ensureJsonObject(response.data, 'OpenAI');
      const content = payload.choices?.[0]?.message?.content;

      if (typeof content !== 'string' || content.trim().length === 0) {
        throw new InvalidApiResponseError(
          'OpenAI /chat/completions response did not contain valid message content.'
        );
      }

      return {
        success: true,
        content,
        model: typeof payload.model === 'string' ? payload.model : request.model,
        latencyMs: Math.round(performance.now() - start),
      };
    } catch (err) {
      return handleAiAxiosError(err, 'OpenAI chat request failed');
    }
  }

  async streamChat(request: LlmStreamChatRequest): Promise<LlmChatResult> {
    if (!request.apiKey || request.apiKey.trim().length === 0) {
      return {
        success: false,
        error: { code: 'INVALID_API_KEY', message: 'OpenAI API key is required.' },
      };
    }

    try {
      const endpoint = validateHttpEndpoint(request.endpointUrl ?? this.defaultEndpoint);
      const body: Record<string, unknown> = {
        model: request.model,
        messages: request.messages,
        max_tokens: request.maxTokens ?? 2048,
        stream: true,
      };
      if (typeof request.temperature === 'number') body.temperature = request.temperature;
      return await streamProviderChat({
        endpoint,
        path: '/chat/completions',
        headers: { Authorization: `Bearer ${request.apiKey.trim()}` },
        body,
        model: request.model,
        providerLabel: 'OpenAI',
        onDelta: request.onDelta,
        signal: request.signal,
      });
    } catch (err) {
      return handleAiAxiosError(err, 'OpenAI chat request failed');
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

    const lowerSelected = selectedModelId.toLowerCase();
    const selectedIsVoice = lowerSelected.includes('realtime') || lowerSelected.includes('audio');
    const fetchedVoiceModel = availableModels?.find((m) => m.supportsVoice);
    const fetchedTextModel = availableModels?.find((m) => !m.supportsVoice);

    if (selectedIsVoice) {
      return {
        explanation: fetchedTextModel?.id || selectedModelId,
        voicePartner: selectedModelId,
        voiceSupported: true,
      };
    }

    if (fetchedVoiceModel) {
      return {
        explanation: selectedModelId,
        voicePartner: fetchedVoiceModel.id,
        voiceSupported: true,
      };
    }

    return {
      explanation: selectedModelId,
      voicePartner: 'Speech bridge (no realtime model in list)',
      voiceSupported: false,
    };
  }
}
