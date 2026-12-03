import axios, { AxiosError } from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTauriAwareAdapter } from '@/features/backend/httpAdapter';
import type { HttpProxyRequest, HttpProxyResponse } from '@/features/backend/types';

describe('Tauri Native HTTP Adapter (httpAdapter.ts)', () => {
  afterEach(() => {
    delete (window as any).__TAURI_INTERNALS__;
  });

  it('returns undefined outside Tauri runtime so standard Axios adapter handles requests', () => {
    expect(createTauriAwareAdapter()).toBeUndefined();
  });

  it('routes axios requests through Tauri proxy when __TAURI_INTERNALS__ is present and parses JSON', async () => {
    (window as any).__TAURI_INTERNALS__ = {};
    const calls: HttpProxyRequest[] = [];

    const proxyFn = vi.fn(async (req: HttpProxyRequest): Promise<HttpProxyResponse> => {
      calls.push(req);
      return {
        status: 200,
        statusText: 'OK',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username: 'test-user', id: 42 }),
      };
    });

    const client = axios.create({
      baseURL: 'https://git.rust-bitcoin.org',
      adapter: createTauriAwareAdapter(proxyFn),
      headers: {
        Authorization: 'token pat-123',
        Accept: 'application/json',
      },
    });

    const res = await client.get('/api/v1/user');
    expect(res.status).toBe(200);
    expect(res.data).toEqual({ username: 'test-user', id: 42 });
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe('GET');
    expect(calls[0].url).toBe('https://git.rust-bitcoin.org/api/v1/user');
    expect(calls[0].headers.Authorization).toBe('token pat-123');
  });

  it('throws AxiosError with parsed error payload on 401/403 status codes', async () => {
    (window as any).__TAURI_INTERNALS__ = {};

    const proxyFn = vi.fn(async (): Promise<HttpProxyResponse> => ({
      status: 401,
      statusText: 'Unauthorized',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message: 'Unauthorized' }),
    }));

    const client = axios.create({
      baseURL: 'https://git.rust-bitcoin.org',
      adapter: createTauriAwareAdapter(proxyFn),
    });

    try {
      await client.get('/api/v1/user');
      expect.unreachable('Expected 401 AxiosError');
    } catch (err) {
      expect(axios.isAxiosError(err)).toBe(true);
      const axErr = err as AxiosError<{ message: string }>;
      expect(axErr.response?.status).toBe(401);
      expect(axErr.response?.data?.message).toBe('Unauthorized');
    }
  });
});
