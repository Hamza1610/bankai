import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import http from 'http';
import { Step3AiProvider } from '@/components/setup/Step3AiProvider';

async function startTestOllamaServer(models: Array<{ name: string; size?: string }>) {
  const server = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.url === '/api/tags') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          models: models.map((m) => ({
            name: m.name,
            details: m.size ? { parameter_size: m.size } : undefined,
          })),
        })
      );
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address() as { port: number };
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function getClosedPortUrl() {
  const server = http.createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address() as { port: number };
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return `http://127.0.0.1:${address.port}`;
}

describe('Step3AiProvider Component (Real Integration Tests)', () => {
  it('renders with Anthropic selected by default without fake model templates', () => {
    render(<Step3AiProvider onNext={() => {}} onBack={() => {}} />);

    expect(screen.getByText('Add LLM Provider')).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/sk-ant-api03/i)).toBeInTheDocument();
    expect(screen.getByText('Test connection to fetch available models')).toBeInTheDocument();
    expect(screen.getAllByText('Pending model fetch')).toHaveLength(2);
  });

  it('switches across OpenAI, Gemini, Ollama, and Custom endpoint inputs', () => {
    render(<Step3AiProvider onNext={() => {}} onBack={() => {}} />);

    fireEvent.click(screen.getByText('OpenAI'));
    expect(screen.getByPlaceholderText(/sk-proj/i)).toBeInTheDocument();

    fireEvent.click(screen.getByText('Google (Gemini)'));
    expect(screen.getByPlaceholderText(/AIza\.\.\./i)).toBeInTheDocument();

    fireEvent.click(screen.getByText('Local (Ollama)'));
    expect(screen.getByText('ENDPOINT URL')).toBeInTheDocument();
    expect(screen.getByDisplayValue('http://localhost:11434')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Custom endpoint'));
    expect(screen.getByText('ENDPOINT URL')).toBeInTheDocument();
    expect(screen.getByText('API KEY (OPTIONAL)')).toBeInTheDocument();
    expect(screen.getByDisplayValue('http://localhost:8000/v1')).toBeInTheDocument();
  });

  it('shows error notice when testing Anthropic without an API key', async () => {
    render(<Step3AiProvider onNext={() => {}} onBack={() => {}} />);

    fireEvent.click(screen.getByRole('button', { name: /Test connection/i }));

    await waitFor(() => {
      expect(screen.getByText(/Anthropic API key is required/i)).toBeInTheDocument();
    });
  });

  it('reports unreachable error when testing Ollama against an unstarted local port', async () => {
    const deadUrl = await getClosedPortUrl();
    render(<Step3AiProvider onNext={() => {}} onBack={() => {}} />);

    fireEvent.click(screen.getByText('Local (Ollama)'));
    const input = screen.getByDisplayValue('http://localhost:11434');
    fireEvent.change(input, { target: { value: deadUrl } });

    fireEvent.click(screen.getByRole('button', { name: /Test connection/i }));

    await waitFor(() => {
      expect(screen.getByText(/Cannot reach the AI endpoint/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/Connected \(/i)).not.toBeInTheDocument();
  });

  it('populates real fetched models when Ollama endpoint is live', async () => {
    const server = await startTestOllamaServer([
      { name: 'codellama:13b', size: '13B' },
      { name: 'deepseek-r1:8b', size: '8B' },
    ]);

    try {
      render(<Step3AiProvider onNext={() => {}} onBack={() => {}} />);

      fireEvent.click(screen.getByText('Local (Ollama)'));
      const input = screen.getByDisplayValue('http://localhost:11434');
      fireEvent.change(input, { target: { value: server.url } });

      fireEvent.click(screen.getByRole('button', { name: /Test connection/i }));

      await waitFor(() => {
        expect(screen.getByText(/Connected \(/i)).toBeInTheDocument();
      });

      const select = screen.getByRole('combobox') as HTMLSelectElement;
      expect(select.value).toBe('codellama:13b');
      expect(screen.getAllByText('codellama:13b').length).toBeGreaterThanOrEqual(2);
      expect(screen.getByRole('option', { name: 'deepseek-r1:8b' })).toBeInTheDocument();
      expect(screen.getByText('Local Whisper / Piper')).toBeInTheDocument();
    } finally {
      await server.close();
    }
  });

  it('invokes onNext and onBack callbacks', () => {
    const handleNext = vi.fn();
    const handleBack = vi.fn();
    render(<Step3AiProvider onNext={handleNext} onBack={handleBack} />);

    fireEvent.click(screen.getByRole('button', { name: /Continue/i }));
    expect(handleNext).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Back/i }));
    expect(handleBack).toHaveBeenCalledTimes(1);
  });
});
