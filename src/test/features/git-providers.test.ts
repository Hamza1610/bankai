import { describe, it, expect, vi, beforeEach } from 'vitest';
import axios from 'axios';
import {
  getGitForgeClient,
  GitHubClient,
  GitLabClient,
  ForgejoClient,
} from '@/features/git-providers';

describe('Git Forge Providers (Axios-based TDD)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('Factory: getGitForgeClient', () => {
    it('returns instances for github, gitlab, and forgejo', () => {
      expect(getGitForgeClient('github')).toBeInstanceOf(GitHubClient);
      expect(getGitForgeClient('gitlab')).toBeInstanceOf(GitLabClient);
      expect(getGitForgeClient('forgejo')).toBeInstanceOf(ForgejoClient);
    });

    it('throws error for unsupported provider', () => {
      expect(() => getGitForgeClient('bitbucket' as any)).toThrowError(
        /Unsupported git forge provider/
      );
    });
  });

  describe('GitHubClient (Axios)', () => {
    const client = new GitHubClient();

    it('returns INVALID_CREDENTIALS for empty token without making network request', async () => {
      const spy = vi.spyOn(axios, 'create');
      const res = await client.validateToken('   ');
      expect(res.isValid).toBe(false);
      if (!res.isValid) {
        expect(res.error.code).toBe('INVALID_CREDENTIALS');
      }
      expect(spy).not.toHaveBeenCalled();
    });

    it('successfully validates classic token with x-oauth-scopes header', async () => {
      const mockGet = vi.fn().mockResolvedValue({
        status: 200,
        headers: {
          'x-oauth-scopes': 'repo, read:org, user:email',
        },
        data: {
          login: 'satoshinakamoto',
          name: 'Satoshi Nakamoto',
          email: 'satoshi@bitcoin.org',
          avatar_url: 'https://github.com/satoshinakamoto.png',
        },
      });

      vi.spyOn(axios, 'create').mockReturnValue({
        get: mockGet,
      } as any);

      const res = await client.validateToken('ghp_valid_mock_token');
      expect(res.isValid).toBe(true);
      if (res.isValid) {
        expect(res.profile.username).toBe('satoshinakamoto');
        expect(res.profile.displayName).toBe('Satoshi Nakamoto');
        expect(res.profile.scopes).toContain('repo');
        expect(res.profile.scopes).toContain('read:org');
      }
      expect(mockGet).toHaveBeenCalledWith('/user');
    });

    it('handles fine-grained personal access tokens (github_pat_)', async () => {
      const mockGet = vi.fn().mockResolvedValue({
        status: 200,
        headers: {},
        data: {
          login: 'contributor',
          name: 'Core Contributor',
        },
      });

      vi.spyOn(axios, 'create').mockReturnValue({
        get: mockGet,
      } as any);

      const res = await client.validateToken('github_pat_11AXYZ_token');
      expect(res.isValid).toBe(true);
      if (res.isValid) {
        expect(res.profile.username).toBe('contributor');
        expect(res.profile.scopes).toContain('fine-grained-token');
      }
    });

    it('returns INVALID_CREDENTIALS on 401 Unauthorized Axios error', async () => {
      const axiosError = new axios.AxiosError(
        'Request failed with status code 401',
        'ERR_BAD_REQUEST',
        undefined,
        undefined,
        {
          status: 401,
          statusText: 'Unauthorized',
          headers: {},
          config: {} as any,
          data: { message: 'Bad credentials' },
        }
      );

      vi.spyOn(axios, 'create').mockReturnValue({
        get: vi.fn().mockRejectedValue(axiosError),
      } as any);

      const res = await client.validateToken('ghp_bad_token');
      expect(res.isValid).toBe(false);
      if (!res.isValid) {
        expect(res.error.code).toBe('INVALID_CREDENTIALS');
        expect(res.error.message).toContain('Bad credentials');
      }
    });

    it('returns NETWORK_ERROR on connection timeout', async () => {
      const timeoutError = new axios.AxiosError(
        'timeout of 10000ms exceeded',
        'ECONNABORTED'
      );

      vi.spyOn(axios, 'create').mockReturnValue({
        get: vi.fn().mockRejectedValue(timeoutError),
      } as any);

      const res = await client.validateToken('ghp_token');
      expect(res.isValid).toBe(false);
      if (!res.isValid) {
        expect(res.error.code).toBe('NETWORK_ERROR');
        expect(res.error.message).toContain('timed out');
      }
    });
  });

  describe('GitLabClient (Axios)', () => {
    const client = new GitLabClient();

    it('validates token on custom GitLab instance URL with PRIVATE-TOKEN header', async () => {
      const mockGet = vi.fn().mockResolvedValue({
        status: 200,
        headers: {},
        data: {
          username: 'gitlab_dev',
          name: 'GitLab Developer',
          email: 'dev@company.gitlab.com',
          avatar_url: 'https://gitlab.com/uploads/user.png',
        },
      });

      const spyCreate = vi.spyOn(axios, 'create').mockReturnValue({
        get: mockGet,
      } as any);

      const res = await client.validateToken('glpat_valid_token', 'https://git.internal.org');
      expect(res.isValid).toBe(true);
      if (res.isValid) {
        expect(res.profile.username).toBe('gitlab_dev');
      }

      expect(spyCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          baseURL: 'https://git.internal.org',
          headers: expect.objectContaining({
            'PRIVATE-TOKEN': 'glpat_valid_token',
          }),
        })
      );
      expect(mockGet).toHaveBeenCalledWith('/api/v4/user');
    });
  });

  describe('ForgejoClient (Axios)', () => {
    const client = new ForgejoClient();

    it('validates token against Codeberg by default with Authorization: token header', async () => {
      const mockGet = vi.fn().mockResolvedValue({
        status: 200,
        headers: {},
        data: {
          username: 'forgejo_user',
          full_name: 'Forgejo Contributor',
          email: 'user@codeberg.org',
          avatar_url: 'https://codeberg.org/avatar/user.png',
        },
      });

      const spyCreate = vi.spyOn(axios, 'create').mockReturnValue({
        get: mockGet,
      } as any);

      const res = await client.validateToken('forgejo_secret_token');
      expect(res.isValid).toBe(true);
      if (res.isValid) {
        expect(res.profile.username).toBe('forgejo_user');
        expect(res.profile.displayName).toBe('Forgejo Contributor');
      }

      expect(spyCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          baseURL: 'https://codeberg.org',
          headers: expect.objectContaining({
            Authorization: 'token forgejo_secret_token',
          }),
        })
      );
      expect(mockGet).toHaveBeenCalledWith('/api/v1/user');
    });

    it('handles 404 with custom INVALID_INSTANCE_URL error message', async () => {
      const axiosError = new axios.AxiosError(
        'Request failed with status code 404',
        'ERR_BAD_REQUEST',
        undefined,
        undefined,
        {
          status: 404,
          statusText: 'Not Found',
          headers: {},
          config: { url: '/api/v1/user' } as any,
          data: {},
        }
      );

      vi.spyOn(axios, 'create').mockReturnValue({
        get: vi.fn().mockRejectedValue(axiosError),
      } as any);

      const res = await client.validateToken('token', 'https://not-forgejo.example.com');
      expect(res.isValid).toBe(false);
      if (!res.isValid) {
        expect(res.error.code).toBe('INVALID_INSTANCE_URL');
        expect(res.error.message).toContain('does not expose Forgejo/Gitea API v1');
      }
    });
  });
});
