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

export class AnthropicClient implements ILlmProviderClient {
  readonly provider: LlmProviderType = 'anthropic';
  readonly defaultEndpoint: string = 'https://api.anthropic.com/v1';

  async testConnection(apiKey: string, endpointUrl?: string): Promise<LlmTestResult> {
    if (!apiKey || apiKey.trim().length === 0) {
      return {
        success: false,
        error: {
          code: 'INVALID_API_KEY',
          message: 'Anthropic API key is required.',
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
            message: 'Anthropic API responded, but returned zero available models.',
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
      return handleAiAxiosError(err, 'Failed to connect to Anthropic API');
    }
  }

  async listModels(apiKey: string, endpointUrl?: string): Promise<LlmModelInfo[]> {
    const endpoint = validateHttpEndpoint(endpointUrl ?? this.defaultEndpoint);
    const client = createAiApiClient(endpoint, {
      'x-api-key': apiKey.trim(),
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    });

    const response = await client.get('/models');
    const payload = ensureJsonObject(response.data, 'Anthropic');

    if (!Array.isArray(payload.data)) {
      throw new InvalidApiResponseError(
        'Anthropic /models response did not include a valid "data" model array.'
      );
    }

    return payload.data
      .filter((m: any) => m && typeof m.id === 'string' && m.id.length > 0)
      .map((m: any) => ({
        id: m.id,
        name: m.display_name || m.id,
        contextWindow: typeof m.context_window === 'number' ? m.context_window : undefined,
        supportsVoice: false,
        description: m.type ? `Anthropic ${m.type}` : undefined,
      }));
  }

  async sendChat(request: LlmChatRequest): Promise<LlmChatResult> {
    if (!request.apiKey || request.apiKey.trim().length === 0) {
      return {
        success: false,
        error: {
          code: 'INVALID_API_KEY',
          message: 'Anthropic API key is required.',
        },
      };
    }

    const start = performance.now();
    try {
      const endpoint = validateHttpEndpoint(request.endpointUrl ?? this.defaultEndpoint);
      const client = createAiApiClient(
        endpoint,
        {
          'x-api-key': request.apiKey.trim(),
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        60000
      );

      const systemParts = request.messages
        .filter((m) => m.role === 'system')
        .map((m) => m.content.trim())
        .filter(Boolean);
      const conversation = request.messages
        .filter((m) => m.role !== 'system')
        .map((m) => ({ role: m.role, content: m.content }));

      const body: Record<string, any> = {
        model: request.model,
        max_tokens: request.maxTokens ?? 2048,
        messages: conversation,
      };
      if (systemParts.length > 0) {
        body.system = systemParts.join('\n\n');
      }
      if (typeof request.temperature === 'number') {
        body.temperature = request.temperature;
      }

      const response = await client.post('/messages', body);
      const payload = ensureJsonObject(response.data, 'Anthropic');
      const blocks = Array.isArray(payload.content) ? payload.content : null;
      if (!blocks) {
        throw new InvalidApiResponseError('Anthropic /messages did not return a valid "content" array.');
      }

      const text = blocks
        .filter((b: any) => b && b.type === 'text' && typeof b.text === 'string')
        .map((b: any) => b.text)
        .join('\n');

      if (!text.trim()) {
        throw new InvalidApiResponseError('Anthropic /messages returned empty text content.');
      }

      return {
        success: true,
        content: text,
        model: typeof payload.model === 'string' ? payload.model : request.model,
        latencyMs: Math.round(performance.now() - start),
      };
    } catch (err) {
      return handleAiAxiosError(err, 'Anthropic chat request failed');
    }
  }

  async streamChat(request: LlmStreamChatRequest): Promise<LlmChatResult> {
    if (!request.apiKey || request.apiKey.trim().length === 0) {
      return {
        success: false,
        error: { code: 'INVALID_API_KEY', message: 'Anthropic API key is required.' },
      };
    }

    try {
      const endpoint = validateHttpEndpoint(request.endpointUrl ?? this.defaultEndpoint);
      const systemParts = request.messages
        .filter((m) => m.role === 'system')
        .map((m) => m.content.trim())
        .filter(Boolean);
      const conversation = request.messages
        .filter((m) => m.role !== 'system')
        .map((m) => ({ role: m.role, content: m.content }));
      const body: Record<string, unknown> = {
        model: request.model,
        max_tokens: request.maxTokens ?? 2048,
        messages: conversation,
        stream: true,
      };
      if (systemParts.length > 0) body.system = systemParts.join('\n\n');
      if (typeof request.temperature === 'number') body.temperature = request.temperature;
      return await streamProviderChat({
        endpoint,
        path: '/messages',
        headers: {
          'x-api-key': request.apiKey.trim(),
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body,
        model: request.model,
        providerLabel: 'Anthropic',
        onDelta: request.onDelta,
        signal: request.signal,
      });
    } catch (err) {
      return handleAiAxiosError(err, 'Anthropic chat request failed');
    }
  }

  getDefaultRoleMapping(selectedModelId: string, availableModels?: LlmModelInfo[]): RoleMapping {
    const matched = availableModels?.find((m) => m.id === selectedModelId);
    const label = matched?.name || selectedModelId;

    return {
      explanation: label || 'Not configured',
      voicePartner: label ? 'Speech bridge (no native voice API)' : 'Not configured',
      voiceSupported: false,
    };
  }
}
