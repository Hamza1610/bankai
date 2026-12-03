import axios, { AxiosError, AxiosInstance, CreateAxiosDefaults } from 'axios';
import { createTauriAwareAdapter } from '@/features/backend/httpAdapter';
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

export function sanitizeGitAuthMessage(rawMessage: string | undefined): string | undefined {
  if (!rawMessage) return undefined;
  const lower = rawMessage.toLowerCase();
  // Forgejo/Gitea concatenates internal auth middleware failures (including token SHA/raw token)
  if (
    lower.includes('invalid number of segments') ||
    lower.includes('access token does not exist') ||
    lower.includes('parse jwt error') ||
    lower.includes('task with token')
  ) {
    return 'Authentication rejected by this server. Verify your personal access token and confirm Instance URL matches the server where the token was created.';
  }
  return rawMessage;
}

export function createApiClient(config: CreateAxiosDefaults): AxiosInstance {
  const adapter = createTauriAwareAdapter();
  return axios.create({
    timeout: 10000,
    ...(adapter ? { adapter } : {}),
    ...config,
  });
}

export function handleAxiosError(err: unknown, defaultMessage: string): GitValidationResult {
  if (axios.isAxiosError(err)) {
    const axiosErr = err as AxiosError<{ message?: string; error?: string } | string>;
    const status = axiosErr.response?.status;
    const data = axiosErr.response?.data;
    const serverMessage = sanitizeGitAuthMessage(
      typeof data === 'object' && data !== null ? data.message || data.error : undefined
    );

    if (status === 401 || status === 403) {
      if (
        status === 403 &&
        typeof data === 'string' &&
        (/verify you.*human|proof.?of.?work|captcha|just a moment/i.test(data) ||
          data.trim().startsWith('<'))
      ) {
        return {
          isValid: false,
          error: {
            code: 'HUMAN_VERIFICATION_REQUIRED',
            message:
              'This server requires an HTTP 403 anti-bot / human-verification check before accepting API requests.',
            details: `HTTP 403 HTML challenge at ${axiosErr.config?.baseURL || axiosErr.config?.url || 'host'}`,
          },
        };
      }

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
