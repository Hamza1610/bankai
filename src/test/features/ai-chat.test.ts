import { describe, it, expect } from 'vitest';
import http from 'http';
import {
  AnthropicClient,
  OpenAiClient,
  OllamaClient,
  CustomClient,
} from '@/features/ai-providers';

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
});
