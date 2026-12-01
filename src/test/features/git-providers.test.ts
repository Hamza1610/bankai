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

    it('returns INVALID_CREDENTIALS on real 401 response', async () => {
      const server = await startLocalForgeServer((_req, res) => {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'Bad credentials' }));
      });

      try {
        const res = await client.validateToken('ghp_bad', server.url);
        expect(res.isValid).toBe(false);
        if (!res.isValid) {
          expect(res.error.code).toBe('INVALID_CREDENTIALS');
          expect(res.error.message).toContain('Bad credentials');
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
  });

  describe('GitLabClient (Real HTTP)', () => {
    const client = new GitLabClient();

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
  });

  describe('ForgejoClient (Real HTTP)', () => {
    const client = new ForgejoClient();

    it('validates token against Forgejo /api/v1/user with Authorization: token header', async () => {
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
  });
});
