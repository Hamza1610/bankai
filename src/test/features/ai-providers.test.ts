import { describe, it, expect } from 'vitest';
import http from 'http';
import {
  getLlmProviderClient,
  AnthropicClient,
  OpenAiClient,
  GeminiClient,
  OllamaClient,
  CustomClient,
  handleAiAxiosError,
} from '@/features/ai-providers';

async function startLocalServer(
  handler: (req: http.IncomingMessage, res: http.ServerResponse) => void
): Promise<{ url: string; close: () => Promise<void> }> {
  const server = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    handler(req, res);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address() as { port: number };
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function getClosedEndpointUrl(suffix: string = ''): Promise<string> {
  const server = http.createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address() as { port: number };
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return `http://127.0.0.1:${address.port}${suffix}`;
}

describe('AI Provider Subsystem (Real HTTP Socket Tests)', () => {
  describe('Provider Factory (getLlmProviderClient)', () => {
    it('returns concrete clients for anthropic, openai, gemini, ollama, and custom', () => {
      expect(getLlmProviderClient('anthropic')).toBeInstanceOf(AnthropicClient);
      expect(getLlmProviderClient('openai')).toBeInstanceOf(OpenAiClient);
      expect(getLlmProviderClient('gemini')).toBeInstanceOf(GeminiClient);
      expect(getLlmProviderClient('ollama')).toBeInstanceOf(OllamaClient);
      expect(getLlmProviderClient('custom')).toBeInstanceOf(CustomClient);
    });

    it('throws error for unsupported provider type', () => {
      expect(() => getLlmProviderClient('unsupported' as any)).toThrow(
        /Unsupported LLM provider/
      );
    });
  });

  describe('AnthropicClient', () => {
    const client = new AnthropicClient();

    it('rejects empty or whitespace API keys immediately', async () => {
      const resEmpty = await client.testConnection('');
      const resSpace = await client.testConnection('   ');

      expect(resEmpty.success).toBe(false);
      if (!resEmpty.success) expect(resEmpty.error.code).toBe('INVALID_API_KEY');

      expect(resSpace.success).toBe(false);
      if (!resSpace.success) expect(resSpace.error.code).toBe('INVALID_API_KEY');
    });

    it('fetches exact models from live Anthropic-compatible /models endpoint', async () => {
      let receivedApiKey: string | string[] | undefined;
      let receivedVersion: string | string[] | undefined;

      const server = await startLocalServer((req, res) => {
        receivedApiKey = req.headers['x-api-key'];
        receivedVersion = req.headers['anthropic-version'];
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            data: [
              { id: 'claude-live-sonnet', display_name: 'Claude Live Sonnet', context_window: 200000 },
              { id: 'claude-live-haiku', display_name: 'Claude Live Haiku', context_window: 200000 },
            ],
          })
        );
      });

      try {
        const res = await client.testConnection('sk-ant-real-test', server.url);
        expect(receivedApiKey).toBe('sk-ant-real-test');
        expect(receivedVersion).toBe('2023-06-01');
        expect(res.success).toBe(true);
        if (res.success) {
          expect(res.models.map((m) => m.id)).toEqual(['claude-live-sonnet', 'claude-live-haiku']);
          expect(res.defaultModel).toBe('claude-live-sonnet');
          expect(res.roleMapping.explanation).toBe('Claude Live Sonnet');
          expect(res.roleMapping.voiceSupported).toBe(false);
        }
      } finally {
        await server.close();
      }
    });

    it('fails with ENDPOINT_UNREACHABLE when nothing is listening (no fallback mock models)', async () => {
      const deadUrl = await getClosedEndpointUrl();
      const res = await client.testConnection('sk-ant-key', deadUrl);
      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.error.code).toBe('ENDPOINT_UNREACHABLE');
      }
    });

    it('fails with INVALID_API_KEY on HTTP 401', async () => {
      const server = await startLocalServer((_req, res) => {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'invalid x-api-key' } }));
      });

      try {
        const res = await client.testConnection('bad-key', server.url);
        expect(res.success).toBe(false);
        if (!res.success) {
          expect(res.error.code).toBe('INVALID_API_KEY');
        }
      } finally {
        await server.close();
      }
    });

    it('fails with INVALID_RESPONSE when endpoint returns empty model array', async () => {
      const server = await startLocalServer((_req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: [] }));
      });

      try {
        const res = await client.testConnection('sk-ant-key', server.url);
        expect(res.success).toBe(false);
        if (!res.success) {
          expect(res.error.code).toBe('INVALID_RESPONSE');
        }
      } finally {
        await server.close();
      }
    });
  });

  describe('OpenAiClient', () => {
    const client = new OpenAiClient();

    it('rejects empty API key immediately', async () => {
      const res = await client.testConnection('');
      expect(res.success).toBe(false);
      if (!res.success) expect(res.error.code).toBe('INVALID_API_KEY');
    });

    it('parses only models actually returned by OpenAI /models and detects voice capability', async () => {
      let receivedAuth: string | undefined;

      const server = await startLocalServer((req, res) => {
        receivedAuth = req.headers.authorization;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            data: [
              { id: 'gpt-4.1-mini' },
              { id: 'gpt-4o-realtime-preview' },
              { id: 'dall-e-3' },
              { id: 'text-embedding-3-small' },
            ],
          })
        );
      });

      try {
        const res = await client.testConnection('sk-proj-test', server.url);
        expect(receivedAuth).toBe('Bearer sk-proj-test');
        expect(res.success).toBe(true);
        if (res.success) {
          expect(res.models.map((m) => m.id)).toEqual([
            'gpt-4.1-mini',
            'gpt-4o-realtime-preview',
          ]);
          expect(res.defaultModel).toBe('gpt-4.1-mini');
          expect(res.roleMapping.voiceSupported).toBe(true);
          expect(res.roleMapping.voicePartner).toBe('gpt-4o-realtime-preview');
        }
      } finally {
        await server.close();
      }
    });

    it('does not fabricate a realtime model when none exists in fetched list', async () => {
      const server = await startLocalServer((_req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: [{ id: 'gpt-4.1-nano' }] }));
      });

      try {
        const res = await client.testConnection('sk-proj-test', server.url);
        expect(res.success).toBe(true);
        if (res.success) {
          expect(res.models.map((m) => m.id)).toEqual(['gpt-4.1-nano']);
          expect(res.roleMapping.voiceSupported).toBe(false);
          expect(res.roleMapping.voicePartner).toContain('no realtime model');
        }
      } finally {
        await server.close();
      }
    });

    it('fails instead of returning fallback models when /models returns empty list', async () => {
      const server = await startLocalServer((_req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: [] }));
      });

      try {
        const res = await client.testConnection('sk-proj-test', server.url);
        expect(res.success).toBe(false);
        if (!res.success) {
          expect(res.error.code).toBe('INVALID_RESPONSE');
        }
      } finally {
        await server.close();
      }
    });
  });

  describe('OllamaClient', () => {
    const client = new OllamaClient();

    it('rejects relative or non-HTTP URLs without making requests', async () => {
      const resMissingScheme = await client.testConnection('', 'localhost:11434');
      expect(resMissingScheme.success).toBe(false);
      if (!resMissingScheme.success) {
        expect(resMissingScheme.error.code).toBe('ENDPOINT_UNREACHABLE');
      }
    });

    it('fails with ENDPOINT_UNREACHABLE when nothing is spun up on the Ollama port', async () => {
      const deadUrl = await getClosedEndpointUrl();
      const res = await client.testConnection('', deadUrl);
      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.error.code).toBe('ENDPOINT_UNREACHABLE');
      }
    });

    it('rejects HTML 200 OK fallback pages with INVALID_RESPONSE', async () => {
      const server = await startLocalServer((_req, res) => {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<!doctype html><html><body>SPA</body></html>');
      });

      try {
        const res = await client.testConnection('', server.url);
        expect(res.success).toBe(false);
        if (!res.success) {
          expect(res.error.code).toBe('INVALID_RESPONSE');
        }
      } finally {
        await server.close();
      }
    });

    it('fails when Ollama has zero pulled models (no fake llama3.3 fallback)', async () => {
      const server = await startLocalServer((_req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ models: [] }));
      });

      try {
        const res = await client.testConnection('', server.url);
        expect(res.success).toBe(false);
        if (!res.success) {
          expect(res.error.code).toBe('INVALID_RESPONSE');
        }
      } finally {
        await server.close();
      }
    });

    it('returns exact installed models from /api/tags', async () => {
      const server = await startLocalServer((req, res) => {
        if (req.url === '/api/tags') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              models: [{ name: 'qwen2.5-coder:7b', details: { parameter_size: '7B' } }],
            })
          );
          return;
        }
        res.writeHead(404);
        res.end();
      });

      try {
        const res = await client.testConnection('', server.url);
        expect(res.success).toBe(true);
        if (res.success) {
          expect(res.models).toHaveLength(1);
          expect(res.models[0].id).toBe('qwen2.5-coder:7b');
          expect(res.roleMapping.explanation).toBe('qwen2.5-coder:7b');
          expect(res.roleMapping.voicePartner).toBe('Local Whisper / Piper');
        }
      } finally {
        await server.close();
      }
    });
  });

  describe('CustomClient', () => {
    const client = new CustomClient();

    it('fails with ENDPOINT_UNREACHABLE when nothing is spun up at custom endpoint', async () => {
      const deadUrl = await getClosedEndpointUrl('/v1');
      const res = await client.testConnection('', deadUrl);
      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.error.code).toBe('ENDPOINT_UNREACHABLE');
      }
    });

    it('rejects non-JSON /models response with INVALID_RESPONSE', async () => {
      const server = await startLocalServer((_req, res) => {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<html>not an llm api</html>');
      });

      try {
        const res = await client.testConnection('', `${server.url}/v1`);
        expect(res.success).toBe(false);
        if (!res.success) {
          expect(res.error.code).toBe('INVALID_RESPONSE');
        }
      } finally {
        await server.close();
      }
    });

    it('loads real models and passes optional Bearer token to OpenAI-compatible server', async () => {
      let receivedAuth: string | undefined;

      const server = await startLocalServer((req, res) => {
        receivedAuth = req.headers.authorization;
        if (req.url === '/v1/models') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              data: [{ id: 'deepseek-r1-distill-qwen-32b' }],
            })
          );
          return;
        }
        res.writeHead(404);
        res.end();
      });

      try {
        const res = await client.testConnection('secret-custom-key', `${server.url}/v1`);
        expect(receivedAuth).toBe('Bearer secret-custom-key');
        expect(res.success).toBe(true);
        if (res.success) {
          expect(res.models[0].id).toBe('deepseek-r1-distill-qwen-32b');
          expect(res.roleMapping.explanation).toBe('deepseek-r1-distill-qwen-32b');
          expect(res.roleMapping.voicePartner).toBe('External / Custom TTS');
        }
      } finally {
        await server.close();
      }
    });
  });

  describe('Error Classification Engine (handleAiAxiosError)', () => {
    it('classifies 401 unauthorized and 429 rate-limit appropriately', () => {
      const unauth = handleAiAxiosError(
        {
          isAxiosError: true,
          response: { status: 401, data: { error: { message: 'Incorrect key' } } },
        },
        'Default'
      );
      expect(unauth.success).toBe(false);
      if (!unauth.success) expect(unauth.error.code).toBe('INVALID_API_KEY');

      const rateLimited = handleAiAxiosError(
        {
          isAxiosError: true,
          response: { status: 429, data: { error: { message: 'Rate limited' } } },
        },
        'Default'
      );
      expect(rateLimited.success).toBe(false);
      if (!rateLimited.success) expect(rateLimited.error.code).toBe('RATE_LIMITED');
    });
  });

  describe('GeminiClient', () => {
    const client = new GeminiClient();

    it('rejects empty keys immediately and maps API_KEY_INVALID 400 responses', async () => {
      const empty = await client.testConnection('   ');
      expect(empty.success).toBe(false);
      if (!empty.success) expect(empty.error.code).toBe('INVALID_API_KEY');

      const server = await startLocalServer((_req, res) => {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            error: {
              code: 400,
              message: 'API key not valid. Please pass a valid API key.',
              status: 'INVALID_ARGUMENT',
              details: [{ reason: 'API_KEY_INVALID' }],
            },
          })
        );
      });

      try {
        const res = await client.testConnection('AIza-bad', server.url);
        expect(res.success).toBe(false);
        if (!res.success) {
          expect(res.error.code).toBe('INVALID_API_KEY');
        }
      } finally {
        await server.close();
      }
    });

    it('fetches generateContent models using x-goog-api-key and normalizes names', async () => {
      let receivedKey: string | string[] | undefined;

      const server = await startLocalServer((req, res) => {
        receivedKey = req.headers['x-goog-api-key'];
        if (req.url === '/models') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              models: [
                {
                  name: 'models/text-embedding-004',
                  supportedGenerationMethods: ['embedContent'],
                },
                {
                  name: 'models/gemini-2.5-pro',
                  displayName: 'Gemini 2.5 Pro',
                  inputTokenLimit: 1048576,
                  supportedGenerationMethods: ['generateContent'],
                },
                {
                  name: 'models/gemini-2.5-flash',
                  displayName: 'Gemini 2.5 Flash',
                  inputTokenLimit: 1048576,
                  supportedGenerationMethods: ['generateContent'],
                },
              ],
            })
          );
          return;
        }
        res.writeHead(404);
        res.end();
      });

      try {
        const res = await client.testConnection('AIza-valid-key', server.url);
        expect(receivedKey).toBe('AIza-valid-key');
        expect(res.success).toBe(true);
        if (res.success) {
          expect(res.models.map((m) => m.id)).toEqual(['gemini-2.5-flash', 'gemini-2.5-pro']);
          expect(res.defaultModel).toBe('gemini-2.5-flash');
          expect(res.roleMapping.explanation).toBe('Gemini 2.5 Flash');
          expect(res.roleMapping.voiceSupported).toBe(false);
        }
      } finally {
        await server.close();
      }
    });
  });
});
