import { listen } from '@tauri-apps/api/event';
import { backendApi, isTauriRuntime } from '@/features/backend/tauriApi';
import { handleAiAxiosError, InvalidApiResponseError, InvalidEndpointUrlError } from './base';
import type { LlmChatResult, LlmStreamChatRequest } from './types';

interface ParsedPiece {
  text: string;
  model?: string;
  full?: boolean;
  error?: string;
}

function readModel(obj: Record<string, unknown>): string | undefined {
  if (typeof obj.model === 'string' && obj.model) return obj.model;
  if (typeof obj.modelVersion === 'string' && obj.modelVersion) return obj.modelVersion;
  const message = obj.message;
  if (message && typeof message === 'object') {
    const nested = (message as { model?: unknown }).model;
    if (typeof nested === 'string' && nested) return nested;
  }
  return undefined;
}

function readError(obj: Record<string, unknown>): string | undefined {
  const err = obj.error;
  if (typeof err === 'string' && err.trim()) return err;
  if (err && typeof err === 'object') {
    const message = (err as { message?: unknown }).message;
    if (typeof message === 'string' && message.trim()) return message;
  }
  return undefined;
}

function textFromBlocks(content: unknown): string {
  if (!Array.isArray(content)) return '';
  return content
    .filter((block) => block && typeof block === 'object' && (block as { type?: string }).type === 'text')
    .map((block) => {
      const text = (block as { text?: unknown }).text;
      return typeof text === 'string' ? text : '';
    })
    .filter(Boolean)
    .join('\n');
}

/** Reads one SSE/NDJSON/JSON chat payload from OpenAI, Anthropic, Gemini, Ollama, or a compatible server. */
export function parseChatStreamObject(value: unknown): ParsedPiece | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const obj = value as Record<string, unknown>;
  const model = readModel(obj);
  const error = readError(obj);

  const candidates = obj.candidates;
  if (Array.isArray(candidates) && candidates[0] && typeof candidates[0] === 'object') {
    const candidate = candidates[0] as Record<string, unknown>;
    const content = candidate.content;
    if (content && typeof content === 'object') {
      const parts = (content as { parts?: unknown }).parts;
      if (Array.isArray(parts)) {
        const text = parts
          .filter((p) => p && typeof p === 'object' && typeof (p as { text?: unknown }).text === 'string')
          .map((p) => (p as { text: string }).text)
          .join('');
        return { text, model, error };
      }
    }
  }

  const choices = obj.choices;
  if (Array.isArray(choices) && choices[0] && typeof choices[0] === 'object') {
    const choice = choices[0] as Record<string, unknown>;
    const delta = choice.delta;
    if (delta && typeof delta === 'object') {
      const content = (delta as { content?: unknown }).content;
      return { text: typeof content === 'string' ? content : '', model, error };
    }
    const message = choice.message;
    if (message && typeof message === 'object') {
      const content = (message as { content?: unknown }).content;
      if (typeof content === 'string') return { text: content, model, full: true, error };
    }
  }

  if (obj.type === 'content_block_delta' && obj.delta && typeof obj.delta === 'object') {
    const text = (obj.delta as { text?: unknown }).text;
    return { text: typeof text === 'string' ? text : '', model, error };
  }

  if (obj.type === 'message_start') {
    return { text: '', model, error };
  }

  if (obj.message && typeof obj.message === 'object') {
    const content = (obj.message as { content?: unknown }).content;
    if (typeof content === 'string') return { text: content, model, error };
  }

  const blockText = textFromBlocks(obj.content);
  if (blockText) return { text: blockText, model, full: true, error };
  if (error) return { text: '', model, error };
  return null;
}

export interface ChatDeltaParser {
  push(chunk: string): string;
  finish(): { content: string; model: string; fresh: string; error: string };
  accumulated(): string;
}

export function createChatDeltaParser(): ChatDeltaParser {
  let raw = '';
  let pendingLine = '';
  let content = '';
  let model = '';
  let emitted = 0;
  let streamError = '';

  const applyPiece = (piece: ParsedPiece | null) => {
    if (!piece) return;
    if (piece.model) model = piece.model;
    if (piece.error) streamError = piece.error;
    if (!piece.text) return;
    content = piece.full ? piece.text : content + piece.text;
  };

  const consumeLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith(':') || trimmed.toLowerCase().startsWith('event:')) return;
    let payload = trimmed;
    if (payload.toLowerCase().startsWith('data:')) payload = payload.slice(5).trim();
    if (!payload || payload === '[DONE]') return;
    if (!payload.startsWith('{')) return;
    try {
      applyPiece(parseChatStreamObject(JSON.parse(payload)));
    } catch {
      // A split JSON line is recovered from the full buffer in finish().
    }
  };

  const takeFresh = (): string => {
    if (content.length < emitted) emitted = 0;
    const fresh = content.slice(emitted);
    emitted = content.length;
    return fresh;
  };

  return {
    push(chunk: string): string {
      raw += chunk;
      pendingLine += chunk;
      const lines = pendingLine.split(/\r?\n/);
      pendingLine = lines.pop() ?? '';
      for (const line of lines) consumeLine(line);
      return takeFresh();
    },
    finish() {
      if (pendingLine.trim()) {
        consumeLine(pendingLine);
        pendingLine = '';
      }
      if (!content.trim()) {
        try {
          applyPiece(parseChatStreamObject(JSON.parse(raw)));
        } catch {
          // Leave content empty so the caller can report an invalid response.
        }
      }
      return { content, model, fresh: takeFresh(), error: streamError };
    },
    accumulated(): string {
      return content;
    },
  };
}

function joinUrl(base: string, path: string): string {
  return `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

class HttpStatusError extends Error {
  status: number;
  body: string;

  constructor(status: number, body: string) {
    super(`HTTP ${status}`);
    this.name = 'HttpStatusError';
    this.status = status;
    this.body = body;
  }
}

function mapStatusError(err: HttpStatusError, providerLabel: string): LlmChatResult {
  let message = `${providerLabel} chat request failed`;
  const trimmed = err.body.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as { error?: { message?: string }; message?: string };
      message = parsed.error?.message || parsed.message || message;
    } catch {
      message = trimmed.slice(0, 280) || message;
    }
  } else if (trimmed) {
    message = trimmed.slice(0, 280);
  }

  if (
    err.status === 401 ||
    err.status === 403 ||
    (err.status === 400 && /API_KEY_INVALID|API key not valid/i.test(err.body))
  ) {
    return {
      success: false,
      error: {
        code: 'INVALID_API_KEY',
        message: 'The provided API key is invalid or unauthorized.',
        details: message,
      },
    };
  }
  if (err.status === 429) {
    return {
      success: false,
      error: {
        code: 'RATE_LIMITED',
        message: 'Rate limit exceeded with the AI provider.',
        details: message,
      },
    };
  }
  return {
    success: false,
    error: {
      code: err.status >= 500 ? 'NETWORK_ERROR' : 'INVALID_RESPONSE',
      message,
    },
  };
}

async function readFetchStream(
  url: string,
  headers: Record<string, string>,
  body: string,
  onChunk: (text: string) => void,
  signal: AbortSignal
): Promise<void> {
  if (signal.aborted) throw new DOMException('The chat request was cancelled.', 'AbortError');
  let response: Response;
  try {
    response = await fetch(url, { method: 'POST', headers, body, signal });
  } catch (err) {
    if (signal.aborted) throw new DOMException('The chat request was cancelled.', 'AbortError');
    if (err instanceof TypeError && /AbortSignal/i.test(err.message)) {
      try {
        response = await fetch(url, { method: 'POST', headers, body });
      } catch (retryErr) {
        if (signal.aborted) throw new DOMException('The chat request was cancelled.', 'AbortError');
        const retryMsg = retryErr instanceof Error ? retryErr.message : 'Cannot reach the AI endpoint.';
        throw new InvalidEndpointUrlError(retryMsg);
      }
    } else {
      const message = err instanceof Error ? err.message : 'Cannot reach the AI endpoint.';
      throw new InvalidEndpointUrlError(message);
    }
  }

  if (!response.ok) {
    throw new HttpStatusError(response.status, await response.text());
  }

  const reader = response.body?.getReader();
  if (!reader) {
    if (signal.aborted) throw new DOMException('The chat request was cancelled.', 'AbortError');
    onChunk(await response.text());
    return;
  }

  const onAbort = () => {
    void reader.cancel().catch(() => {});
  };
  signal.addEventListener('abort', onAbort, { once: true });
  try {
    const decoder = new TextDecoder();
    while (true) {
      if (signal.aborted) throw new DOMException('The chat request was cancelled.', 'AbortError');
      const { done, value } = await reader.read();
      if (done) break;
      onChunk(decoder.decode(value, { stream: true }));
    }
    const tail = decoder.decode();
    if (tail && !signal.aborted) onChunk(tail);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

async function readTauriStream(
  url: string,
  headers: Record<string, string>,
  body: string,
  timeoutMs: number,
  onChunk: (text: string) => void,
  signal: AbortSignal
): Promise<void> {
  if (signal.aborted) throw new DOMException('The chat request was cancelled.', 'AbortError');
  const streamId = `chat-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  let received = '';
  const unlisten = await listen<string>(`http-stream://${streamId}`, (event) => {
    if (typeof event.payload !== 'string' || !event.payload) return;
    received += event.payload;
    onChunk(event.payload);
  });

  try {
    const full = await backendApi.proxyHttpStream({
      streamId,
      method: 'POST',
      url,
      headers,
      body,
      timeoutMs,
    });
    if (full.startsWith(received) && full.length > received.length) {
      onChunk(full.slice(received.length));
    } else if (!received && full) {
      onChunk(full);
    }
  } finally {
    unlisten();
  }
}

export interface StreamProviderChatOptions {
  endpoint: string;
  path: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
  model: string;
  providerLabel: string;
  onDelta?: LlmStreamChatRequest['onDelta'];
  signal?: AbortSignal;
  timeoutMs?: number;
}

function combineAbortSignals(primary?: AbortSignal, secondary?: AbortSignal): AbortSignal {
  if (primary && secondary) {
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function') {
      return AbortSignal.any([primary, secondary]);
    }
    const controller = new AbortController();
    const forwardAbort = () => {
      if (!controller.signal.aborted) controller.abort();
    };
    if (primary.aborted || secondary.aborted) {
      controller.abort();
      return controller.signal;
    }
    primary.addEventListener('abort', forwardAbort, { once: true });
    secondary.addEventListener('abort', forwardAbort, { once: true });
    return controller.signal;
  }
  return primary ?? secondary ?? new AbortController().signal;
}

export function parseTauriHttpError(
  message: string,
  providerLabel: string
): LlmChatResult | null {
  const match = /^HTTP (\d{3}):\s*([\s\S]*)$/i.exec(message.trim());
  if (!match) return null;

  const status = Number(match[1]);
  const rawBody = match[2]?.trim() || '';
  return mapStatusError(new HttpStatusError(status, rawBody), providerLabel);
}

/**
 * Posts a streaming chat completion and reports text as tokens arrive.
 * A provider that returns one JSON body instead of SSE still completes the turn.
 */
export async function streamProviderChat(options: StreamProviderChatOptions): Promise<LlmChatResult> {
  const start = performance.now();
  const parser = createChatDeltaParser();
  const timeoutMs = options.timeoutMs ?? 180000;
  const timeoutSignal =
    typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(timeoutMs)
      : undefined;
  const signal = combineAbortSignals(options.signal, timeoutSignal);

  const emit = (fresh: string) => {
    if (fresh) options.onDelta?.(fresh, parser.accumulated());
  };

  try {
    const url = joinUrl(options.endpoint, options.path);
    const headers = {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream, application/json',
      ...options.headers,
    };
    const body = JSON.stringify(options.body);
    const onChunk = (text: string) => {
      if (!signal.aborted) emit(parser.push(text));
    };

    if (isTauriRuntime()) {
      let onAbort: (() => void) | null = null;
      const abortPromise = new Promise<never>((_, reject) => {
        if (signal.aborted) {
          reject(new DOMException('The chat request was cancelled.', 'AbortError'));
          return;
        }
        onAbort = () => reject(new DOMException('The chat request was cancelled.', 'AbortError'));
        signal.addEventListener('abort', onAbort, { once: true });
      });
      try {
        await Promise.race([
          readTauriStream(url, headers, body, timeoutMs, onChunk, signal),
          abortPromise,
        ]);
      } finally {
        if (onAbort) signal.removeEventListener('abort', onAbort);
      }
    } else {
      await readFetchStream(url, headers, body, onChunk, signal);
    }

    const done = parser.finish();
    emit(done.fresh);
    const content = parser.accumulated();
    if (!content.trim()) {
      throw new InvalidApiResponseError(
        done.error || `${options.providerLabel} chat response did not contain valid message content.`
      );
    }

    return {
      success: true,
      content,
      model: done.model || options.model,
      latencyMs: Math.round(performance.now() - start),
    };
  } catch (err) {
    if (err instanceof HttpStatusError) return mapStatusError(err, options.providerLabel);
    if (err instanceof InvalidApiResponseError || err instanceof InvalidEndpointUrlError) {
      return handleAiAxiosError(err, `${options.providerLabel} chat request failed`);
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { success: false, error: { code: 'UNKNOWN', message: 'The chat request was cancelled.' } };
    }
    const message = err instanceof Error ? err.message : String(err);
    const tauriStatus = parseTauriHttpError(message, options.providerLabel);
    if (tauriStatus) return tauriStatus;
    if (/abort|timeout/i.test(message)) {
      return {
        success: false,
        error: { code: 'NETWORK_ERROR', message: 'The model took too long to respond.', details: message },
      };
    }
    return {
      success: false,
      error: {
        code: 'ENDPOINT_UNREACHABLE',
        message: 'Cannot reach the AI endpoint. Check URL or local runner status.',
        details: message,
      },
    };
  }
}
