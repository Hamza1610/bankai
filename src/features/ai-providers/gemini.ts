import axios from 'axios';
import { streamProviderChat } from './chatStream';
import {
  ILlmProviderClient,
  LlmChatRequest,
  LlmChatResult,
  LlmModelInfo,
  LlmProviderType,
  LlmStreamChatRequest,
  LlmTestFailure,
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

function normalizeGeminiModelId(rawId: string): string {
  const trimmed = rawId.trim();
  return trimmed.startsWith('models/') ? trimmed.slice('models/'.length) : trimmed;
}

function buildGeminiRequestBody(request: LlmChatRequest): Record<string, unknown> {
  const systemParts = request.messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content.trim())
    .filter(Boolean);
  const contents = request.messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

  const generationConfig: Record<string, unknown> = {
    maxOutputTokens: request.maxTokens ?? 2048,
  };
  if (typeof request.temperature === 'number') {
    generationConfig.temperature = request.temperature;
  }

  const body: Record<string, unknown> = {
    contents,
    generationConfig,
  };
  if (systemParts.length > 0) {
    body.systemInstruction = { parts: [{ text: systemParts.join('\n\n') }] };
  }
  return body;
}

function mapGeminiError(err: unknown, defaultMessage: string): LlmTestFailure {
  if (axios.isAxiosError(err) && err.response?.status === 400) {
    const raw = JSON.stringify(err.response.data ?? '');
    if (/API_KEY_INVALID|API key not valid/i.test(raw)) {
      const msg = (err.response.data as any)?.error?.message || 'Gemini API key is invalid.';
      return {
        success: false,
        error: {
          code: 'INVALID_API_KEY',
          message: 'The provided API key is invalid or unauthorized.',
          details: msg,
        },
      };
    }
  }
  return handleAiAxiosError(err, defaultMessage);
}

export class GeminiClient implements ILlmProviderClient {
  readonly provider: LlmProviderType = 'gemini';
  readonly defaultEndpoint: string = 'https://generativelanguage.googleapis.com/v1beta';

  async testConnection(apiKey: string, endpointUrl?: string): Promise<LlmTestResult> {
    if (!apiKey || apiKey.trim().length === 0) {
      return {
        success: false,
        error: {
          code: 'INVALID_API_KEY',
          message: 'Gemini API key is required.',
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
            message: 'Gemini API responded, but returned zero compatible models.',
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
      return mapGeminiError(err, 'Failed to connect to Gemini API');
    }
  }

  async listModels(apiKey: string, endpointUrl?: string): Promise<LlmModelInfo[]> {
    const endpoint = validateHttpEndpoint(endpointUrl ?? this.defaultEndpoint);
    const client = createAiApiClient(endpoint, {
      'x-goog-api-key': apiKey.trim(),
    });

    const response = await client.get('/models');
    const payload = ensureJsonObject(response.data, 'Gemini');

    if (!Array.isArray(payload.models)) {
      throw new InvalidApiResponseError(
        'Gemini /models response did not include a valid "models" array.'
      );
    }

    const parsed: LlmModelInfo[] = payload.models
      .filter((m: any) => {
        if (!m || typeof m.name !== 'string' || m.name.trim().length === 0) return false;
        const id = normalizeGeminiModelId(m.name).toLowerCase();
        if (id.includes('embedding') || id.includes('aqa')) return false;
        if (Array.isArray(m.supportedGenerationMethods)) {
          return m.supportedGenerationMethods.includes('generateContent');
        }
        return id.includes('gemini');
      })
      .map((m: any) => {
        const id = normalizeGeminiModelId(m.name);
        return {
          id,
          name: typeof m.displayName === 'string' && m.displayName.trim() ? m.displayName : id,
          contextWindow: typeof m.inputTokenLimit === 'number' ? m.inputTokenLimit : undefined,
          supportsVoice: false,
          description:
            typeof m.description === 'string' && m.description.trim()
              ? m.description.trim()
              : 'Google Gemini model',
        };
      });

    parsed.sort((a, b) => {
      if (a.id === 'gemini-2.5-flash') return -1;
      if (b.id === 'gemini-2.5-flash') return 1;
      return a.id.localeCompare(b.id);
    });

    return parsed;
  }

  async sendChat(request: LlmChatRequest): Promise<LlmChatResult> {
    if (!request.apiKey || request.apiKey.trim().length === 0) {
      return {
        success: false,
        error: {
          code: 'INVALID_API_KEY',
          message: 'Gemini API key is required.',
        },
      };
    }

    const start = performance.now();
    try {
      const endpoint = validateHttpEndpoint(request.endpointUrl ?? this.defaultEndpoint);
      const modelId = normalizeGeminiModelId(request.model);
      const client = createAiApiClient(
        endpoint,
        {
          'x-goog-api-key': request.apiKey.trim(),
        },
        60000
      );

      const response = await client.post(
        `/models/${encodeURIComponent(modelId)}:generateContent`,
        buildGeminiRequestBody(request)
      );
      const payload = ensureJsonObject(response.data, 'Gemini');
      const parts = payload.candidates?.[0]?.content?.parts;
      if (!Array.isArray(parts)) {
        throw new InvalidApiResponseError(
          'Gemini :generateContent did not return valid candidate parts.'
        );
      }

      const content = parts
        .filter((p: any) => p && typeof p.text === 'string')
        .map((p: any) => p.text)
        .join('');

      if (!content.trim()) {
        throw new InvalidApiResponseError('Gemini :generateContent returned empty text content.');
      }

      return {
        success: true,
        content,
        model: typeof payload.modelVersion === 'string' ? payload.modelVersion : modelId,
        latencyMs: Math.round(performance.now() - start),
      };
    } catch (err) {
      return mapGeminiError(err, 'Gemini chat request failed');
    }
  }

  async streamChat(request: LlmStreamChatRequest): Promise<LlmChatResult> {
    if (!request.apiKey || request.apiKey.trim().length === 0) {
      return {
        success: false,
        error: {
          code: 'INVALID_API_KEY',
          message: 'Gemini API key is required.',
        },
      };
    }

    try {
      const endpoint = validateHttpEndpoint(request.endpointUrl ?? this.defaultEndpoint);
      const modelId = normalizeGeminiModelId(request.model);
      return await streamProviderChat({
        endpoint,
        path: `/models/${encodeURIComponent(modelId)}:streamGenerateContent?alt=sse`,
        headers: { 'x-goog-api-key': request.apiKey.trim() },
        body: buildGeminiRequestBody(request),
        model: modelId,
        providerLabel: 'Gemini',
        onDelta: request.onDelta,
        signal: request.signal,
      });
    } catch (err) {
      return mapGeminiError(err, 'Gemini chat request failed');
    }
  }

  getDefaultRoleMapping(selectedModelId: string, availableModels?: LlmModelInfo[]): RoleMapping {
    const matched = availableModels?.find((m) => m.id === selectedModelId);
    const label = matched?.name || selectedModelId;

    return {
      explanation: label || 'Not configured',
      voicePartner: label ? 'Piper / Speech bridge' : 'Not configured',
      voiceSupported: false,
    };
  }
}
