import axios, { AxiosAdapter, AxiosError, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { backendApi, isTauriRuntime } from './tauriApi';
import type { HttpProxyRequest, HttpProxyResponse } from './types';

function resolveRequestUrl(config: InternalAxiosRequestConfig): string {
  const uri = axios.getUri(config);
  if (/^https?:\/\//i.test(uri)) {
    return uri;
  }
  const base = (config.baseURL || '').replace(/\/+$/, '');
  const path = uri.replace(/^\/+/, '');
  return base && path ? `${base}/${path}` : base || uri;
}

function normalizeHeaders(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== 'object') return out;

  const source =
    typeof (raw as { toJSON?: () => Record<string, unknown> }).toJSON === 'function'
      ? (raw as { toJSON: () => Record<string, unknown> }).toJSON()
      : (raw as Record<string, unknown>);

  for (const [key, val] of Object.entries(source)) {
    if (val === undefined || val === null || typeof val === 'object') continue;
    const strVal = String(val).trim();
    if (strVal.length > 0) {
      out[key] = strVal;
    }
  }
  return out;
}

function parseResponseBody(
  body: string,
  responseHeaders: Record<string, string>,
  responseType?: string
): unknown {
  if (responseType === 'text') {
    return body;
  }
  const contentType = (responseHeaders['content-type'] || '').toLowerCase();
  const trimmed = body.trim();
  const looksLikeJson = trimmed.startsWith('{') || trimmed.startsWith('[');
  if (responseType === 'json' || contentType.includes('json') || looksLikeJson) {
    try {
      return JSON.parse(body);
    } catch {
      return body;
    }
  }
  return body;
}

/**
 * Creates an Axios adapter backed by Rust's reqwest client when running inside
 * the Tauri desktop shell, avoiding WebView CORS blocks on self-hosted git/LLM servers.
 * Returns undefined in standard browser / Vitest environments so native Axios handles HTTP.
 */
export function createTauriAwareAdapter(
  proxyFn: (req: HttpProxyRequest) => Promise<HttpProxyResponse> = (req) =>
    backendApi.proxyHttpRequest(req)
): AxiosAdapter | undefined {
  if (!isTauriRuntime()) {
    return undefined;
  }

  return async (config: InternalAxiosRequestConfig): Promise<AxiosResponse> => {
    const url = resolveRequestUrl(config);
    const headers = normalizeHeaders(config.headers);
    const body =
      config.data === undefined || config.data === null
        ? null
        : typeof config.data === 'string'
        ? config.data
        : JSON.stringify(config.data);

    let proxyRes: HttpProxyResponse;
    try {
      proxyRes = await proxyFn({
        method: (config.method || 'GET').toUpperCase(),
        url,
        headers,
        body,
        timeoutMs: typeof config.timeout === 'number' && config.timeout > 0 ? config.timeout : undefined,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new AxiosError(msg || 'Network request failed via desktop backend', 'ERR_NETWORK', config);
    }

    const parsedData = parseResponseBody(proxyRes.body, proxyRes.headers, config.responseType);
    const response: AxiosResponse = {
      data: parsedData,
      status: proxyRes.status,
      statusText: proxyRes.statusText,
      headers: proxyRes.headers,
      config,
    };

    const validateStatus = config.validateStatus ?? ((s: number) => s >= 200 && s < 300);
    if (!validateStatus(proxyRes.status)) {
      const code =
        proxyRes.status >= 500 ? AxiosError.ERR_BAD_RESPONSE : AxiosError.ERR_BAD_REQUEST;
      throw new AxiosError(
        `Request failed with status code ${proxyRes.status}`,
        code,
        config,
        undefined,
        response
      );
    }

    return response;
  };
}
