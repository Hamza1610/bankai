import { IGitForgeClient, GitValidationResult, RemoteRepositoryItem } from './types';
import { createApiClient, handleAxiosError, normalizeGitInstanceUrl } from './base';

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

    const urlCheck = normalizeGitInstanceUrl(instanceUrl || this.defaultInstanceUrl);
    if (!urlCheck.ok) {
      return urlCheck.error;
    }

    const http = createApiClient({
      baseURL: urlCheck.url,
      headers: {
        'PRIVATE-TOKEN': trimmed,
        Accept: 'application/json',
      },
    });

    try {
      const response = await http.get<{
        username?: string;
        name?: string;
        email?: string;
        avatar_url?: string;
      }>('/api/v4/user');

      if (
        !response.data ||
        typeof response.data !== 'object' ||
        typeof response.data.username !== 'string' ||
        response.data.username.trim().length === 0
      ) {
        return {
          isValid: false,
          error: {
            code: 'INVALID_INSTANCE_URL',
            message: `Endpoint at "${urlCheck.url}" did not return a valid GitLab user JSON profile.`,
          },
        };
      }

      let scopes: string[] = [];
      try {
        const tokenMeta = await http.get<{ scopes?: string[] }>('/api/v4/personal_access_tokens/self');
        if (Array.isArray(tokenMeta.data?.scopes)) {
          scopes = tokenMeta.data.scopes;
        }
      } catch {
        // Older GitLab instances or OAuth tokens may not expose /personal_access_tokens/self
      }

      return {
        isValid: true,
        profile: {
          username: response.data.username,
          displayName: response.data.name || response.data.username,
          email: response.data.email,
          avatarUrl: response.data.avatar_url,
          scopes,
        },
      };
    } catch (err: unknown) {
      return handleAxiosError(err, 'Failed to connect to GitLab instance.');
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
        'PRIVATE-TOKEN': trimmed,
        Accept: 'application/json',
      },
    });

    const response = await http.get<
      Array<{
        id?: number | string;
        path_with_namespace?: string;
        http_url_to_repo?: string;
        default_branch?: string;
        visibility?: string;
        description?: string | null;
        last_activity_at?: string;
      }>
    >('/api/v4/projects?membership=true&order_by=last_activity_at&per_page=30');

    if (!Array.isArray(response.data)) return [];
    return response.data
      .filter(
        (r) => typeof r.path_with_namespace === 'string' && typeof r.http_url_to_repo === 'string'
      )
      .map((r) => ({
        id: String(r.id ?? r.path_with_namespace),
        fullName: r.path_with_namespace as string,
        cloneUrl: r.http_url_to_repo as string,
        defaultBranch: r.default_branch,
        isPrivate: r.visibility === 'private',
        description: r.description ?? undefined,
        updatedAt: r.last_activity_at,
        provider: 'gitlab',
      }));
  }
}
