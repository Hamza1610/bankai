import { ILlmProviderClient, LlmModelInfo, LlmProviderType, LlmTestResult, RoleMapping } from './types';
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

  getDefaultRoleMapping(selectedModelId: string, _availableModels?: LlmModelInfo[]): RoleMapping {
    return {
      explanation: selectedModelId || 'Not configured',
      voicePartner: selectedModelId ? 'Local Whisper / Piper' : 'Not configured',
      voiceSupported: false,
    };
  }
}
