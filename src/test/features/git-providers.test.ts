import { describe, it, expect } from 'vitest';
import http from 'http';
import {
  getGitForgeClient,
  GitHubClient,
  GitLabClient,
  ForgejoClient,
} from '@/features/git-providers';

async function startLocalForgeServer(
  handler: (req: http.IncomingMessage, res: http.ServerResponse) => void
): Promise<{ url: string; close: () => Promise<void> }> {
  const server = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Expose-Headers', 'x-oauth-scopes');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    handler(req, res);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address() as { port: number };
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function getClosedUrl(): Promise<string> {
  const server = http.createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address() as { port: number };
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return `http://127.0.0.1:${address.port}`;
}

describe('Git Forge Providers (Real HTTP Socket Tests)', () => {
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

  describe('GitHubClient (Real HTTP)', () => {
    const client = new GitHubClient();

    it('returns INVALID_CREDENTIALS for empty token without network call', async () => {
      const res = await client.validateToken('   ');
      expect(res.isValid).toBe(false);
      if (!res.isValid) {
        expect(res.error.code).toBe('INVALID_CREDENTIALS');
      }
    });

    it('validates token over real HTTP and parses x-oauth-scopes', async () => {
      let authHeader: string | undefined;
      const server = await startLocalForgeServer((req, res) => {
        authHeader = req.headers.authorization;
        if (req.url === '/user') {
          res.writeHead(200, {
            'Content-Type': 'application/json',
            'x-oauth-scopes': 'repo, read:org',
          });
          res.end(
            JSON.stringify({
              login: 'satoshinakamoto',
              name: 'Satoshi Nakamoto',
              email: 'satoshi@bitcoin.org',
              avatar_url: 'https://github.com/satoshinakamoto.png',
            })
          );
          return;
        }
        res.writeHead(404);
        res.end();
      });

      try {
        const res = await client.validateToken('ghp_live_test_token', server.url);
        expect(authHeader).toBe('Bearer ghp_live_test_token');
        expect(res.isValid).toBe(true);
        if (res.isValid) {
          expect(res.profile.username).toBe('satoshinakamoto');
          expect(res.profile.displayName).toBe('Satoshi Nakamoto');
          expect(res.profile.scopes).toEqual(['repo', 'read:org']);
        }
      } finally {
        await server.close();
      }
    });

    it('rejects wrong GitHub PAT (401 Unauthorized) and prevents connection', async () => {
      const server = await startLocalForgeServer((_req, res) => {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'Bad credentials' }));
      });

      try {
        const res = await client.validateToken('ghp_wrong_token', server.url);
        expect(res.isValid).toBe(false);
        if (!res.isValid) {
          expect(res.error.code).toBe('INVALID_CREDENTIALS');
          expect(res.error.message).toContain('Bad credentials');
        }
      } finally {
        await server.close();
      }
    });

    it('rejects HTML 200 responses instead of falling back to unknown username', async () => {
      const server = await startLocalForgeServer((_req, res) => {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<html><body>Not GitHub</body></html>');
      });

      try {
        const res = await client.validateToken('ghp_token', server.url);
        expect(res.isValid).toBe(false);
        if (!res.isValid) {
          expect(res.error.code).toBe('INVALID_INSTANCE_URL');
        }
      } finally {
        await server.close();
      }
    });

    it('returns NETWORK_ERROR when endpoint is closed', async () => {
      const deadUrl = await getClosedUrl();
      const res = await client.validateToken('ghp_token', deadUrl);
      expect(res.isValid).toBe(false);
      if (!res.isValid) {
        expect(res.error.code).toBe('NETWORK_ERROR');
      }
    });

    it('lists accessible repositories from /user/repos over HTTP', async () => {
      let authHeader: string | undefined;
      let requestUrl: string | undefined;

      const server = await startLocalForgeServer((req, res) => {
        authHeader = req.headers.authorization;
        requestUrl = req.url;
        if (req.url === '/user/repos?sort=updated&per_page=30') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify([
              {
                id: 101,
                full_name: 'octocat/bankai-core',
                clone_url: 'https://github.com/octocat/bankai-core.git',
                default_branch: 'main',
                private: false,
                description: 'AI pair programmer',
                updated_at: '2026-12-10T10:00:00Z',
              },
              {
                id: 102,
                full_name: 'octocat/secret-notes',
                clone_url: 'https://github.com/octocat/secret-notes.git',
                default_branch: 'dev',
                private: true,
                description: null,
              },
            ])
          );
          return;
        }
        res.writeHead(404);
        res.end();
      });

      try {
        const repos = await client.listAccessibleRepos('ghp_repo_token', server.url);
        expect(authHeader).toBe('Bearer ghp_repo_token');
        expect(requestUrl).toBe('/user/repos?sort=updated&per_page=30');
        expect(repos).toEqual([
          {
            id: '101',
            fullName: 'octocat/bankai-core',
            cloneUrl: 'https://github.com/octocat/bankai-core.git',
            defaultBranch: 'main',
            isPrivate: false,
            description: 'AI pair programmer',
            updatedAt: '2026-12-10T10:00:00Z',
            provider: 'github',
          },
          {
            id: '102',
            fullName: 'octocat/secret-notes',
            cloneUrl: 'https://github.com/octocat/secret-notes.git',
            defaultBranch: 'dev',
            isPrivate: true,
            description: undefined,
            updatedAt: undefined,
            provider: 'github',
          },
        ]);
      } finally {
        await server.close();
      }
    });
  });

  describe('GitLabClient (Real HTTP)', () => {
    const client = new GitLabClient();

    it('returns INVALID_CREDENTIALS for empty token', async () => {
      const res = await client.validateToken('');
      expect(res.isValid).toBe(false);
      if (!res.isValid) {
        expect(res.error.code).toBe('INVALID_CREDENTIALS');
      }
    });

    it('validates token against GitLab instance with PRIVATE-TOKEN header and real token scopes', async () => {
      let privateTokenHeader: string | string[] | undefined;

      const server = await startLocalForgeServer((req, res) => {
        privateTokenHeader = req.headers['private-token'];
        if (req.url === '/api/v4/user') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              username: 'gitlab_dev',
              name: 'GitLab Developer',
              email: 'dev@gitlab.example.org',
            })
          );
          return;
        }
        if (req.url === '/api/v4/personal_access_tokens/self') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ scopes: ['read_api', 'write_repository'] }));
          return;
        }
        res.writeHead(404);
        res.end();
      });

      try {
        const res = await client.validateToken('glpat_valid_token', server.url);
        expect(privateTokenHeader).toBe('glpat_valid_token');
        expect(res.isValid).toBe(true);
        if (res.isValid) {
          expect(res.profile.username).toBe('gitlab_dev');
          expect(res.profile.scopes).toEqual(['read_api', 'write_repository']);
        }
      } finally {
        await server.close();
      }
    });

    it('rejects wrong GitLab PAT (401 Unauthorized) and prevents connection', async () => {
      const server = await startLocalForgeServer((_req, res) => {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: '401 Unauthorized' }));
      });

      try {
        const res = await client.validateToken('glpat_invalid_token', server.url);
        expect(res.isValid).toBe(false);
        if (!res.isValid) {
          expect(res.error.code).toBe('INVALID_CREDENTIALS');
          expect(res.error.message).toContain('401 Unauthorized');
        }
      } finally {
        await server.close();
      }
    });

    it('rejects HTML 200 responses from misconfigured GitLab instance URL', async () => {
      const server = await startLocalForgeServer((_req, res) => {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<html><body>Not GitLab</body></html>');
      });

      try {
        const res = await client.validateToken('glpat_token', server.url);
        expect(res.isValid).toBe(false);
        if (!res.isValid) {
          expect(res.error.code).toBe('INVALID_INSTANCE_URL');
        }
      } finally {
        await server.close();
      }
    });

    it('returns NETWORK_ERROR when GitLab instance is unreachable', async () => {
      const deadUrl = await getClosedUrl();
      const res = await client.validateToken('glpat_token', deadUrl);
      expect(res.isValid).toBe(false);
      if (!res.isValid) {
        expect(res.error.code).toBe('NETWORK_ERROR');
      }
    });

    it('lists accessible membership projects from /api/v4/projects over HTTP', async () => {
      let privateTokenHeader: string | string[] | undefined;

      const server = await startLocalForgeServer((req, res) => {
        privateTokenHeader = req.headers['private-token'];
        if (req.url === '/api/v4/projects?membership=true&order_by=last_activity_at&per_page=30') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify([
              {
                id: 55,
                path_with_namespace: 'team/payments-api',
                http_url_to_repo: 'https://gitlab.example.org/team/payments-api.git',
                default_branch: 'main',
                visibility: 'private',
                description: 'Internal payments service',
                last_activity_at: '2026-12-11T09:00:00Z',
              },
            ])
          );
          return;
        }
        res.writeHead(404);
        res.end();
      });

      try {
        const repos = await client.listAccessibleRepos('glpat_repos', server.url);
        expect(privateTokenHeader).toBe('glpat_repos');
        expect(repos).toEqual([
          {
            id: '55',
            fullName: 'team/payments-api',
            cloneUrl: 'https://gitlab.example.org/team/payments-api.git',
            defaultBranch: 'main',
            isPrivate: true,
            description: 'Internal payments service',
            updatedAt: '2026-12-11T09:00:00Z',
            provider: 'gitlab',
          },
        ]);
      } finally {
        await server.close();
      }
    });
  });

  describe('ForgejoClient / Gitea (Real HTTP)', () => {
    const client = new ForgejoClient();

    it('returns INVALID_CREDENTIALS for empty token', async () => {
      const res = await client.validateToken('  ');
      expect(res.isValid).toBe(false);
      if (!res.isValid) {
        expect(res.error.code).toBe('INVALID_CREDENTIALS');
      }
    });

    it('validates token against Forgejo / Gitea /api/v1/user with Authorization: token header', async () => {
      let authHeader: string | undefined;

      const server = await startLocalForgeServer((req, res) => {
        authHeader = req.headers.authorization;
        if (req.url === '/api/v1/user') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              username: 'forgejo_user',
              full_name: 'Forgejo Contributor',
              email: 'user@codeberg.org',
            })
          );
          return;
        }
        res.writeHead(404);
        res.end();
      });

      try {
        const res = await client.validateToken('forgejo_secret', server.url);
        expect(authHeader).toBe('token forgejo_secret');
        expect(res.isValid).toBe(true);
        if (res.isValid) {
          expect(res.profile.username).toBe('forgejo_user');
          expect(res.profile.displayName).toBe('Forgejo Contributor');
        }
      } finally {
        await server.close();
      }
    });

    it('rejects wrong Forgejo / Gitea PAT (401 Unauthorized) and prevents connection', async () => {
      const server = await startLocalForgeServer((_req, res) => {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'token is required or invalid' }));
      });

      try {
        const res = await client.validateToken('forgejo_bad_pat', server.url);
        expect(res.isValid).toBe(false);
        if (!res.isValid) {
          expect(res.error.code).toBe('INVALID_CREDENTIALS');
          expect(res.error.message).toContain('token is required or invalid');
        }
      } finally {
        await server.close();
      }
    });

    it('rejects 403 Forbidden Forgejo / Gitea PAT with INVALID_CREDENTIALS', async () => {
      const server = await startLocalForgeServer((_req, res) => {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'insufficient scope' }));
      });

      try {
        const res = await client.validateToken('forgejo_limited_pat', server.url);
        expect(res.isValid).toBe(false);
        if (!res.isValid) {
          expect(res.error.code).toBe('INVALID_CREDENTIALS');
        }
      } finally {
        await server.close();
      }
    });

    it('handles 404 with custom INVALID_INSTANCE_URL error message', async () => {
      const server = await startLocalForgeServer((_req, res) => {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({}));
      });

      try {
        const res = await client.validateToken('token', server.url);
        expect(res.isValid).toBe(false);
        if (!res.isValid) {
          expect(res.error.code).toBe('INVALID_INSTANCE_URL');
          expect(res.error.message).toContain('does not expose Forgejo/Gitea API v1');
        }
      } finally {
        await server.close();
      }
    });

    it('rejects HTML 200 responses from wrong Forgejo / Gitea URL', async () => {
      const server = await startLocalForgeServer((_req, res) => {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<html><body>Wrong Server</body></html>');
      });

      try {
        const res = await client.validateToken('token', server.url);
        expect(res.isValid).toBe(false);
        if (!res.isValid) {
          expect(res.error.code).toBe('INVALID_INSTANCE_URL');
        }
      } finally {
        await server.close();
      }
    });

    it('returns NETWORK_ERROR when Forgejo / Gitea instance is closed', async () => {
      const deadUrl = await getClosedUrl();
      const res = await client.validateToken('token', deadUrl);
      expect(res.isValid).toBe(false);
      if (!res.isValid) {
        expect(res.error.code).toBe('NETWORK_ERROR');
      }
    });

    it('lists accessible repositories from /api/v1/user/repos over HTTP', async () => {
      let authHeader: string | undefined;

      const server = await startLocalForgeServer((req, res) => {
        authHeader = req.headers.authorization;
        if (req.url === '/api/v1/user/repos?limit=30') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify([
              {
                id: 9,
                full_name: 'forgejo_user/mesh-node',
                clone_url: 'https://codeberg.org/forgejo_user/mesh-node.git',
                default_branch: 'trunk',
                private: false,
                description: 'P2P mesh daemon',
                updated_at: '2026-12-09T12:30:00Z',
              },
            ])
          );
          return;
        }
        res.writeHead(404);
        res.end();
      });

      try {
        const repos = await client.listAccessibleRepos('forgejo_pat', server.url);
        expect(authHeader).toBe('token forgejo_pat');
        expect(repos).toEqual([
          {
            id: '9',
            fullName: 'forgejo_user/mesh-node',
            cloneUrl: 'https://codeberg.org/forgejo_user/mesh-node.git',
            defaultBranch: 'trunk',
            isPrivate: false,
            description: 'P2P mesh daemon',
            updatedAt: '2026-12-09T12:30:00Z',
            provider: 'forgejo',
          },
        ]);
      } finally {
        await server.close();
      }
    });
  });
});
