import { describe, it, expect } from 'vitest';
import http from 'http';
import {
  AnthropicClient,
  OpenAiClient,
  GeminiClient,
  OllamaClient,
  CustomClient,
} from '@/features/ai-providers';
import {
  createChatDeltaParser,
  parseTauriHttpError,
} from '@/features/ai-providers/chatStream';

async function startChatServer(
  handler: (req: http.IncomingMessage, body: string, res: http.ServerResponse) => void
) {
  const server = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    let body = '';
    req.on('data', (chunk) => {
      body += chunk.toString();
    });
    req.on('end', () => handler(req, body, res));
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address() as { port: number };
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function getClosedUrl(): Promise<string> {
  const server = http.createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address() as { port: number };
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return `http://127.0.0.1:${address.port}`;
}

describe('Live LLM sendChat Implementation (Real HTTP Socket Tests)', () => {
  it('AnthropicClient sends /messages with system field separation and parses text blocks', async () => {
    const client = new AnthropicClient();
    let capturedBody: any = null;
    let capturedKey: string | string[] | undefined;

    const server = await startChatServer((req, body, res) => {
      capturedKey = req.headers['x-api-key'];
      capturedBody = JSON.parse(body);
      if (req.url === '/messages') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            model: 'claude-3-5-sonnet-20241022',
            content: [{ type: 'text', text: 'Sums fees across a package.' }],
          })
        );
        return;
      }
      res.writeHead(404);
      res.end();
    });

    try {
      const res = await client.sendChat({
        apiKey: 'sk-ant-real',
        model: 'claude-3-5-sonnet-20241022',
        endpointUrl: server.url,
        messages: [
          { role: 'system', content: 'Enforce strict human authorship.' },
          { role: 'user', content: 'Explain CalculatePackageFee.' },
        ],
      });

      expect(capturedKey).toBe('sk-ant-real');
      expect(capturedBody.system).toBe('Enforce strict human authorship.');
      expect(capturedBody.messages).toEqual([
        { role: 'user', content: 'Explain CalculatePackageFee.' },
      ]);
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.content).toBe('Sums fees across a package.');
      }
    } finally {
      await server.close();
    }
  });

  it('OpenAiClient sends /chat/completions and classifies 429 rate-limits properly', async () => {
    const client = new OpenAiClient();
    let calls = 0;

    const server = await startChatServer((req, _body, res) => {
      calls += 1;
      if (req.url === '/chat/completions' && calls === 1) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            model: 'gpt-4o',
            choices: [{ message: { content: 'Checks package.empty() first.' } }],
          })
        );
        return;
      }
      res.writeHead(429, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'Rate limit exceeded' } }));
    });

    try {
      const ok = await client.sendChat({
        apiKey: 'sk-proj-test',
        model: 'gpt-4o',
        endpointUrl: server.url,
        messages: [{ role: 'user', content: 'Explain line 144.' }],
      });
      expect(ok.success).toBe(true);
      if (ok.success) expect(ok.content).toBe('Checks package.empty() first.');

      const limited = await client.sendChat({
        apiKey: 'sk-proj-test',
        model: 'gpt-4o',
        endpointUrl: server.url,
        messages: [{ role: 'user', content: 'Retry' }],
      });
      expect(limited.success).toBe(false);
      if (!limited.success) expect(limited.error.code).toBe('RATE_LIMITED');
    } finally {
      await server.close();
    }
  });

  it('OllamaClient posts to /api/chat and fails cleanly when runner is down', async () => {
    const client = new OllamaClient();
    const server = await startChatServer((req, body, res) => {
      const parsed = JSON.parse(body);
      expect(parsed.stream).toBe(false);
      if (req.url === '/api/chat') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            model: 'qwen2.5-coder:7b',
            message: { role: 'assistant', content: 'Local explanation response.' },
          })
        );
        return;
      }
      res.writeHead(404);
      res.end();
    });

    try {
      const ok = await client.sendChat({
        apiKey: '',
        model: 'qwen2.5-coder:7b',
        endpointUrl: server.url,
        messages: [{ role: 'user', content: 'Walk me through this.' }],
      });
      expect(ok.success).toBe(true);
      if (ok.success) expect(ok.content).toBe('Local explanation response.');
    } finally {
      await server.close();
    }

    const deadUrl = await getClosedUrl();
    const down = await client.sendChat({
      apiKey: '',
      model: 'qwen2.5-coder:7b',
      endpointUrl: deadUrl,
      messages: [{ role: 'user', content: 'Hello' }],
    });
    expect(down.success).toBe(false);
    if (!down.success) expect(down.error.code).toBe('ENDPOINT_UNREACHABLE');
  });

  it('CustomClient sends optional Bearer token and rejects HTML 200 responses', async () => {
    const client = new CustomClient();
    const server = await startChatServer((req, _body, res) => {
      if (req.url === '/v1/chat/completions' && req.headers.authorization === 'Bearer custom-key') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            model: 'deepseek-r1',
            choices: [{ message: { content: 'Custom model explanation.' } }],
          })
        );
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<html>not an api</html>');
    });

    try {
      const ok = await client.sendChat({
        apiKey: 'custom-key',
        model: 'deepseek-r1',
        endpointUrl: `${server.url}/v1`,
        messages: [{ role: 'user', content: 'Hi' }],
      });
      expect(ok.success).toBe(true);
      if (ok.success) expect(ok.content).toBe('Custom model explanation.');

      const badHtml = await client.sendChat({
        apiKey: '',
        model: 'deepseek-r1',
        endpointUrl: `${server.url}/v1`,
        messages: [{ role: 'user', content: 'Hi' }],
      });
      expect(badHtml.success).toBe(false);
      if (!badHtml.success) expect(badHtml.error.code).toBe('INVALID_RESPONSE');
    } finally {
      await server.close();
    }
  });

  it('OpenAiClient.streamChat emits tokens as SSE chunks arrive', async () => {
    const client = new OpenAiClient();
    const partials: string[] = [];
    const server = await startChatServer((req, body, res) => {
      const parsed = JSON.parse(body);
      expect(parsed.stream).toBe(true);
      expect(req.url).toBe('/chat/completions');
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
      });
      res.write('data: {"model":"gpt-4o","choices":[{"delta":{"content":"Hello"}}]}\n\n');
      res.write('data: {"choices":[{"delta":{"content":" there"}}]}\n\n');
      res.end('data: [DONE]\n\n');
    });

    try {
      const streamed = await client.streamChat({
        apiKey: 'sk-proj-test',
        model: 'gpt-4o',
        endpointUrl: server.url,
        messages: [{ role: 'user', content: 'Hi' }],
        onDelta: (_delta, accumulated) => partials.push(accumulated),
      });
      expect(streamed.success).toBe(true);
      if (streamed.success) {
        expect(streamed.content).toBe('Hello there');
        expect(streamed.model).toBe('gpt-4o');
      }
      expect(partials.at(-1)).toBe('Hello there');

      const parser = createChatDeltaParser();
      expect(parser.push('data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n')).toBe('Hello');
      expect(parser.push('data: {"choices":[{"delta":{"content":" there"}}]}\n\n')).toBe(' there');
      expect(parser.finish().content).toBe('Hello there');
    } finally {
      await server.close();
    }
  });

  it('maps Tauri proxy HTTP errors and streams cleanly even without AbortSignal.any', async () => {
    const unauthorized = parseTauriHttpError(
      'HTTP 401: {"error":{"message":"Incorrect API key provided"}}',
      'OpenAI'
    );
    expect(unauthorized?.success).toBe(false);
    if (unauthorized && !unauthorized.success) {
      expect(unauthorized.error.code).toBe('INVALID_API_KEY');
      expect(unauthorized.error.details).toContain('Incorrect API key provided');
    }

    const rateLimited = parseTauriHttpError('HTTP 429: Slow down', 'Anthropic');
    expect(rateLimited?.success).toBe(false);
    if (rateLimited && !rateLimited.success) {
      expect(rateLimited.error.code).toBe('RATE_LIMITED');
    }

    const client = new OpenAiClient();
    const server = await startChatServer((_req, _body, res) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.end('data: {"choices":[{"delta":{"content":"Compatible fallback"}}]}\n\ndata: [DONE]\n\n');
    });

    const originalAny = (AbortSignal as unknown as { any?: unknown }).any;
    try {
      (AbortSignal as unknown as { any?: unknown }).any = undefined;
      const controller = new AbortController();
      const res = await client.streamChat({
        apiKey: 'sk-proj-test',
        model: 'gpt-4o',
        endpointUrl: server.url,
        messages: [{ role: 'user', content: 'Hi' }],
        signal: controller.signal,
      });
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.content).toBe('Compatible fallback');
      }
    } finally {
      (AbortSignal as unknown as { any?: unknown }).any = originalAny;
      await server.close();
    }
  });

  it('GeminiClient sends systemInstruction + role mapping on :generateContent and streams :streamGenerateContent SSE', async () => {
    const client = new GeminiClient();
    let capturedUrl = '';
    let capturedKey: string | string[] | undefined;
    let capturedBody: any = null;

    const server = await startChatServer((req, body, res) => {
      capturedUrl = req.url || '';
      capturedKey = req.headers['x-goog-api-key'];
      capturedBody = JSON.parse(body);

      if (capturedUrl === '/models/gemini-2.5-flash:generateContent') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            modelVersion: 'gemini-2.5-flash',
            candidates: [{ content: { parts: [{ text: 'Verifies mempool fee rate.' }] } }],
          })
        );
        return;
      }

      if (capturedUrl === '/models/gemini-2.5-flash:streamGenerateContent?alt=sse') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        res.write('data: {"modelVersion":"gemini-2.5-flash","candidates":[{"content":{"parts":[{"text":"Hello"}]}}]}\n\n');
        res.end('data: {"candidates":[{"content":{"parts":[{"text":" Gemini"}]}}]}\n\n');
        return;
      }

      res.writeHead(404);
      res.end();
    });

    try {
      const chatRes = await client.sendChat({
        apiKey: 'AIza-test-gemini',
        model: 'models/gemini-2.5-flash',
        endpointUrl: server.url,
        messages: [
          { role: 'system', content: 'Be concise.' },
          { role: 'user', content: 'Hi' },
          { role: 'assistant', content: 'Hello' },
          { role: 'user', content: 'Explain fees.' },
        ],
      });

      expect(capturedKey).toBe('AIza-test-gemini');
      expect(capturedBody.systemInstruction).toEqual({ parts: [{ text: 'Be concise.' }] });
      expect(capturedBody.contents).toEqual([
        { role: 'user', parts: [{ text: 'Hi' }] },
        { role: 'model', parts: [{ text: 'Hello' }] },
        { role: 'user', parts: [{ text: 'Explain fees.' }] },
      ]);
      expect(chatRes.success).toBe(true);
      if (chatRes.success) {
        expect(chatRes.content).toBe('Verifies mempool fee rate.');
      }

      const partials: string[] = [];
      const streamRes = await client.streamChat({
        apiKey: 'AIza-test-gemini',
        model: 'gemini-2.5-flash',
        endpointUrl: server.url,
        messages: [{ role: 'user', content: 'Stream test' }],
        onDelta: (_d, acc) => partials.push(acc),
      });
      expect(streamRes.success).toBe(true);
      if (streamRes.success) {
        expect(streamRes.content).toBe('Hello Gemini');
        expect(streamRes.model).toBe('gemini-2.5-flash');
      }
      expect(partials.at(-1)).toBe('Hello Gemini');

      const parser = createChatDeltaParser();
      expect(
        parser.push('data: {"candidates":[{"content":{"parts":[{"text":"Part 1"}]}}]}\n\n')
      ).toBe('Part 1');
      expect(parser.finish().content).toBe('Part 1');
    } finally {
      await server.close();
    }
  });
});
