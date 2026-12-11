import { IGitForgeClient, GitValidationResult, RemoteRepositoryItem } from './types';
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

  async listAccessibleRepos(token: string, instanceUrl?: string): Promise<RemoteRepositoryItem[]> {
    const trimmed = token.trim();
    if (!trimmed) return [];
    const urlCheck = normalizeGitInstanceUrl(instanceUrl || this.defaultInstanceUrl);
    if (!urlCheck.ok) return [];

    const http = createApiClient({
      baseURL: urlCheck.url,
      headers: {
        Authorization: `Bearer ${trimmed}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
    });

    const response = await http.get<
      Array<{
        id?: number | string;
        full_name?: string;
        clone_url?: string;
        default_branch?: string;
        private?: boolean;
        description?: string | null;
        updated_at?: string;
      }>
    >('/user/repos?sort=updated&per_page=30');

    if (!Array.isArray(response.data)) return [];
    return response.data
      .filter((r) => typeof r.full_name === 'string' && typeof r.clone_url === 'string')
      .map((r) => ({
        id: String(r.id ?? r.full_name),
        fullName: r.full_name as string,
        cloneUrl: r.clone_url as string,
        defaultBranch: r.default_branch,
        isPrivate: Boolean(r.private),
        description: r.description ?? undefined,
        updatedAt: r.updated_at,
        provider: 'github',
      }));
  }
}
