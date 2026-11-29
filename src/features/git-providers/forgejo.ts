import { IGitForgeClient, GitValidationResult } from './types';
import { createApiClient, handleAxiosError } from './base';

export class ForgejoClient implements IGitForgeClient {
  readonly provider = 'forgejo' as const;
  readonly defaultInstanceUrl = 'https://codeberg.org';

  getRequiredScopes(): string[] {
    return ['repo', 'user'];
  }

  async validateToken(token: string, instanceUrl?: string): Promise<GitValidationResult> {
    const trimmed = token.trim();
    if (!trimmed) {
      return {
        isValid: false,
        error: {
          code: 'INVALID_CREDENTIALS',
          message: 'Token cannot be empty.',
        },
      };
    }

    let baseURL = (instanceUrl || this.defaultInstanceUrl).trim().replace(/\/+$/, '');
    if (!baseURL.startsWith('http://') && !baseURL.startsWith('https://')) {
      baseURL = `https://${baseURL}`;
    }

    const http = createApiClient({
      baseURL,
      headers: {
        Authorization: `token ${trimmed}`,
        Accept: 'application/json',
        'User-Agent': 'Bankai-OSCE',
      },
    });

    try {
      const response = await http.get<{
        username?: string;
        login?: string;
        full_name?: string;
        email?: string;
        avatar_url?: string;
      }>('/api/v1/user');

      const username = response.data.username || response.data.login || 'unknown';

      return {
        isValid: true,
        profile: {
          username,
          displayName: response.data.full_name || username,
          email: response.data.email,
          avatarUrl: response.data.avatar_url,
          scopes: ['repo', 'user'],
        },
      };
    } catch (err: unknown) {
      const result = handleAxiosError(err, 'Failed to connect to Forgejo instance.');
      if (!result.isValid && result.error.code === 'INVALID_INSTANCE_URL') {
        result.error.message = `Instance at "${baseURL}" does not expose Forgejo/Gitea API v1. Please verify the URL.`;
      }
      return result;
    }
  }
}
