import { IGitForgeClient, GitValidationResult } from './types';
import { createApiClient, handleAxiosError } from './base';

export class GitLabClient implements IGitForgeClient {
  readonly provider = 'gitlab' as const;
  readonly defaultInstanceUrl = 'https://gitlab.com';

  getRequiredScopes(): string[] {
    return ['read_api', 'read_repository', 'write_repository'];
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

    const baseURL = (instanceUrl || this.defaultInstanceUrl).replace(/\/+$/, '');

    const http = createApiClient({
      baseURL,
      headers: {
        'PRIVATE-TOKEN': trimmed,
        Accept: 'application/json',
        'User-Agent': 'Bankai-OSCE',
      },
    });

    try {
      const response = await http.get<{
        username: string;
        name?: string;
        email?: string;
        avatar_url?: string;
      }>('/api/v4/user');

      return {
        isValid: true,
        profile: {
          username: response.data.username || 'unknown',
          displayName: response.data.name || response.data.username,
          email: response.data.email,
          avatarUrl: response.data.avatar_url,
          scopes: ['read_api', 'read_repository'],
        },
      };
    } catch (err: unknown) {
      return handleAxiosError(err, 'Failed to connect to GitLab instance.');
    }
  }
}
