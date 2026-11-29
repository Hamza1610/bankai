import { IGitForgeClient, GitValidationResult } from './types';
import { createApiClient, handleAxiosError } from './base';

export class GitHubClient implements IGitForgeClient {
  readonly provider = 'github' as const;
  readonly defaultInstanceUrl = 'https://api.github.com';

  getRequiredScopes(): string[] {
    return ['repo', 'read:org'];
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
        Authorization: `Bearer ${trimmed}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'Bankai-OSCE',
      },
    });

    try {
      const response = await http.get<{
        login: string;
        name?: string;
        email?: string;
        avatar_url?: string;
      }>('/user');

      // GitHub exposes granted OAuth scopes in header for Classic tokens (ghp_)
      const rawScopes = response.headers['x-oauth-scopes'] || '';
      const scopes = typeof rawScopes === 'string' && rawScopes.length > 0
        ? rawScopes.split(',').map((s) => s.trim())
        : trimmed.startsWith('github_pat_')
        ? ['fine-grained-token']
        : ['repo'];

      return {
        isValid: true,
        profile: {
          username: response.data.login || 'unknown',
          displayName: response.data.name || response.data.login,
          email: response.data.email,
          avatarUrl: response.data.avatar_url,
          scopes,
        },
      };
    } catch (err: unknown) {
      return handleAxiosError(err, 'Failed to connect to GitHub API.');
    }
  }
}
