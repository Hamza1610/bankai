import { IGitForgeClient, GitValidationResult } from './types';
import { createApiClient, handleAxiosError, normalizeGitInstanceUrl } from './base';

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

    const urlCheck = normalizeGitInstanceUrl(instanceUrl || this.defaultInstanceUrl);
    if (!urlCheck.ok) {
      return urlCheck.error;
    }

    const http = createApiClient({
      baseURL: urlCheck.url,
      headers: {
        Authorization: `Bearer ${trimmed}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'Bankai-OSCE',
      },
    });

    try {
      const response = await http.get<{
        login?: string;
        name?: string;
        email?: string;
        avatar_url?: string;
      }>('/user');

      if (
        !response.data ||
        typeof response.data !== 'object' ||
        typeof response.data.login !== 'string' ||
        response.data.login.trim().length === 0
      ) {
        return {
          isValid: false,
          error: {
            code: 'INVALID_INSTANCE_URL',
            message: `Endpoint at "${urlCheck.url}" did not return a valid GitHub user JSON profile.`,
          },
        };
      }

      const rawScopes = response.headers?.['x-oauth-scopes'] || '';
      const scopes =
        typeof rawScopes === 'string' && rawScopes.trim().length > 0
          ? rawScopes.split(',').map((s) => s.trim()).filter(Boolean)
          : trimmed.startsWith('github_pat_')
          ? ['fine-grained-token']
          : [];

      return {
        isValid: true,
        profile: {
          username: response.data.login,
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
