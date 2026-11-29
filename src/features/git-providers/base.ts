import axios, { AxiosError, AxiosInstance, CreateAxiosDefaults } from 'axios';
import { GitValidationResult } from './types';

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
    const serverMessage = axiosErr.response?.data?.message || axiosErr.response?.data?.error;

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
