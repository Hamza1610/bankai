import axios, { AxiosError, AxiosInstance, CreateAxiosDefaults } from 'axios';
import { GitValidationResult } from './types';

export function normalizeGitInstanceUrl(rawUrl: string): { ok: true; url: string } | { ok: false; error: GitValidationResult } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: {
        isValid: false,
        error: {
          code: 'INVALID_INSTANCE_URL',
          message: 'Instance URL cannot be empty.',
        },
      },
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      error: {
        isValid: false,
        error: {
          code: 'INVALID_INSTANCE_URL',
          message: `Invalid instance URL "${trimmed}". Must start with http:// or https://.`,
        },
      },
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      ok: false,
      error: {
        isValid: false,
        error: {
          code: 'INVALID_INSTANCE_URL',
          message: `Unsupported protocol "${parsed.protocol}". Use http:// or https://.`,
        },
      },
    };
  }

  return { ok: true, url: trimmed.replace(/\/+$/, '') };
}

export function createApiClient(config: CreateAxiosDefaults): AxiosInstance {
  return axios.create({
    timeout: 10000,
    ...config,
  });
}

export function handleAxiosError(err: unknown, defaultMessage: string): GitValidationResult {
  if (axios.isAxiosError(err)) {
    const axiosErr = err as AxiosError<{ message?: string; error?: string }>;
    const status = axiosErr.response?.status;
    const data = axiosErr.response?.data;
    const serverMessage =
      typeof data === 'object' && data !== null ? data.message || data.error : undefined;

    if (status === 401 || status === 403) {
      return {
        isValid: false,
        error: {
          code: 'INVALID_CREDENTIALS',
          message: serverMessage || 'Invalid or unauthorized personal access token.',
          details: `HTTP ${status}: ${axiosErr.response?.statusText || 'Unauthorized'}`,
        },
      };
    }

    if (status === 404) {
      return {
        isValid: false,
        error: {
          code: 'INVALID_INSTANCE_URL',
          message: serverMessage || 'Endpoint not found. Please verify the instance URL.',
          details: `HTTP 404: ${axiosErr.config?.url}`,
        },
      };
    }

    if (axiosErr.code === 'ECONNABORTED' || axiosErr.message.includes('timeout')) {
      return {
        isValid: false,
        error: {
          code: 'NETWORK_ERROR',
          message: 'Connection timed out. Please check your network or server availability.',
        },
      };
    }

    return {
      isValid: false,
      error: {
        code: 'NETWORK_ERROR',
        message: serverMessage || axiosErr.message || defaultMessage,
        details: axiosErr.code,
      },
    };
  }

  return {
    isValid: false,
    error: {
      code: 'NETWORK_ERROR',
      message: (err as Error)?.message || defaultMessage,
    },
  };
}
