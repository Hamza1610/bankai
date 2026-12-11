import { IGitForgeClient, GitValidationResult, RemoteRepositoryItem } from './types';
import { createApiClient, handleAxiosError, normalizeGitInstanceUrl } from './base';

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

    let rawUrl = (instanceUrl || this.defaultInstanceUrl).trim();
    if (rawUrl && !rawUrl.startsWith('http://') && !rawUrl.startsWith('https://')) {
      rawUrl = `https://${rawUrl}`;
    }

    const urlCheck = normalizeGitInstanceUrl(rawUrl);
    if (!urlCheck.ok) {
      return urlCheck.error;
    }

    const baseURL = urlCheck.url;

    const http = createApiClient({
      baseURL,
      headers: {
        Authorization: `token ${trimmed}`,
        Accept: 'application/json',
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

      const username =
        typeof response.data === 'object' && response.data !== null
          ? response.data.username || response.data.login
          : undefined;

      if (typeof username !== 'string' || username.trim().length === 0) {
        return {
          isValid: false,
          error: {
            code: 'INVALID_INSTANCE_URL',
            message: `Instance at "${baseURL}" did not return a valid Forgejo/Gitea user JSON profile.`,
          },
        };
      }

      return {
        isValid: true,
        profile: {
          username,
          displayName: response.data.full_name || username,
          email: response.data.email,
          avatarUrl: response.data.avatar_url,
          scopes: [],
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

  async listAccessibleRepos(token: string, instanceUrl?: string): Promise<RemoteRepositoryItem[]> {
    const trimmed = token.trim();
    if (!trimmed) return [];
    let rawUrl = (instanceUrl || this.defaultInstanceUrl).trim();
    if (rawUrl && !rawUrl.startsWith('http://') && !rawUrl.startsWith('https://')) {
      rawUrl = `https://${rawUrl}`;
    }
    const urlCheck = normalizeGitInstanceUrl(rawUrl);
    if (!urlCheck.ok) return [];

    const http = createApiClient({
      baseURL: urlCheck.url,
      headers: {
        Authorization: `token ${trimmed}`,
        Accept: 'application/json',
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
    >('/api/v1/user/repos?limit=30');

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
        provider: 'forgejo',
      }));
  }
}
