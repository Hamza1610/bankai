import axios, { AxiosInstance } from 'axios';
import { createTauriAwareAdapter } from '@/features/backend/httpAdapter';
import { LlmTestFailure } from './types';

export class InvalidEndpointUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidEndpointUrlError';
  }
}

export class InvalidApiResponseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidApiResponseError';
  }
}

export function validateHttpEndpoint(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new InvalidEndpointUrlError('Endpoint URL is required.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new InvalidEndpointUrlError(
      `Invalid endpoint URL "${trimmed}". Must be a full URL starting with http:// or https://.`
    );
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new InvalidEndpointUrlError(
      `Unsupported URL protocol "${parsed.protocol}". Use http:// or https://.`
    );
  }

  return trimmed.replace(/\/+$/, '');
}

export function ensureJsonObject(data: unknown, providerLabel: string): Record<string, any> {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new InvalidApiResponseError(
      `Unexpected non-JSON response from ${providerLabel}. Verify the endpoint URL.`
    );
  }
  return data as Record<string, any>;
}

export function createAiApiClient(
  baseUrl: string,
  headers: Record<string, string> = {},
  timeoutMs: number = 12000
): AxiosInstance {
  const adapter = createTauriAwareAdapter();
  return axios.create({
    baseURL: baseUrl,
    ...(adapter ? { adapter } : {}),
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...headers,
    },
    timeout: timeoutMs,
  });
}

export function handleAiAxiosError(err: unknown, defaultMessage: string): LlmTestFailure {
  if (err instanceof InvalidEndpointUrlError) {
    return {
      success: false,
      error: {
        code: 'ENDPOINT_UNREACHABLE',
        message: err.message,
      },
    };
  }

  if (err instanceof InvalidApiResponseError) {
    return {
      success: false,
      error: {
        code: 'INVALID_RESPONSE',
        message: err.message,
      },
    };
  }

  if (axios.isAxiosError(err)) {
    const status = err.response?.status;
    const responseData = err.response?.data;

    let message = defaultMessage;
    if (typeof responseData === 'object' && responseData !== null) {
      message = (responseData as any).error?.message || (responseData as any).message || defaultMessage;
    }

    if (status === 401 || status === 403) {
      return {
        success: false,
        error: {
          code: 'INVALID_API_KEY',
          message: 'The provided API key is invalid or unauthorized.',
          details: message,
        },
      };
    }

    if (status === 429) {
      return {
        success: false,
        error: {
          code: 'RATE_LIMITED',
          message: 'Rate limit exceeded with the AI provider.',
          details: message,
        },
      };
    }

    if (!err.response) {
      return {
        success: false,
        error: {
          code: 'ENDPOINT_UNREACHABLE',
          message: 'Cannot reach the AI endpoint. Check URL or local runner status.',
          details: err.message,
        },
      };
    }

    return {
      success: false,
      error: {
        code: 'NETWORK_ERROR',
        message,
        details: err.message,
      },
    };
  }

  const errMessage = err instanceof Error ? err.message : String(err);
  return {
    success: false,
    error: {
      code: 'UNKNOWN',
      message: errMessage || defaultMessage,
    },
  };
}
