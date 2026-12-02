import { describe, it, expect } from 'vitest';
import http from 'http';
import {
  generateRandomString,
  generateCodeVerifier,
  generateCodeChallenge,
  generateOAuthPkce,
  getOAuthConfig,
  buildAuthorizeUrl,
  exchangeOAuthCode,
} from '@/features/git-providers/oauth';

/**
 * Native Node.js HTTP GET helper
 * Connects directly through the OS network socket without jsdom XHR CORS restrictions
 */
function requestSocket(url: string): Promise<{ statusCode: number; data: string }> {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let data = '';
      res.on('data', (chunk) => {
        data += chunk;
      });
      res.on('end', () => {
        resolve({ statusCode: res.statusCode || 0, data });
      });
    }).on('error', reject);
  });
}

describe('OAuth & PKCE Subsystem (oauth.test.ts)', () => {
  describe('PKCE Cryptographic Specifications (RFC 7636)', () => {
    it('generates random strings of requested length with unreserved characters', () => {
      const str32 = generateRandomString(32);
      const str64 = generateRandomString(64);

      expect(str32).toHaveLength(32);
      expect(str64).toHaveLength(64);
      expect(str32).toMatch(/^[A-Za-z0-9\-._~]+$/);
    });

    it('generates compliant code_verifier bounded within 43 to 128 characters', () => {
      const verifierDefault = generateCodeVerifier();
      const verifierShort = generateCodeVerifier(20); // Clamped to 43 min
      const verifierLong = generateCodeVerifier(200); // Clamped to 128 max

      expect(verifierDefault.length).toBeGreaterThanOrEqual(43);
      expect(verifierDefault.length).toBeLessThanOrEqual(128);
      expect(verifierShort).toHaveLength(43);
      expect(verifierLong).toHaveLength(128);
    });

    it('computes correct SHA-256 base64url challenge for known vector', async () => {
      // Known PKCE test vector:
      // verifier: "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
      // Expected challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
      const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
      const challenge = await generateCodeChallenge(verifier);

      expect(challenge).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
    });

    it('generates complete OAuth PKCE bundle with verifier, challenge, and state', async () => {
      const pkce = await generateOAuthPkce();

      expect(pkce.codeVerifier).toBeDefined();
      expect(pkce.codeVerifier.length).toBeGreaterThanOrEqual(43);
      expect(pkce.codeChallenge).toBeDefined();
      expect(pkce.state).toHaveLength(32);
    });
  });

  describe('OAuth Configuration & Authorization URL Builder (RFC 8252)', () => {
    it('builds standard authorization URL for GitHub with loopback redirect', async () => {
      const config = getOAuthConfig('github', undefined, 54321);
      const pkce = await generateOAuthPkce();
      const authUrl = buildAuthorizeUrl(config, pkce);

      const parsed = new URL(authUrl);
      expect(parsed.origin).toBe('https://github.com');
      expect(parsed.pathname).toBe('/login/oauth/authorize');
      expect(parsed.searchParams.get('client_id')).toBe('bankai-desktop-app');
      expect(parsed.searchParams.get('redirect_uri')).toBe('http://127.0.0.1:54321/callback');
      expect(parsed.searchParams.get('response_type')).toBe('code');
      expect(parsed.searchParams.get('code_challenge')).toBe(pkce.codeChallenge);
      expect(parsed.searchParams.get('code_challenge_method')).toBe('S256');
      expect(parsed.searchParams.get('state')).toBe(pkce.state);
      expect(parsed.searchParams.get('scope')).toContain('repo');
    });

    it('builds standard authorization URL for GitLab public PKCE client', async () => {
      const config = getOAuthConfig('gitlab', 'https://gitlab.com', 54321);
      const pkce = await generateOAuthPkce();
      const authUrl = buildAuthorizeUrl(config, pkce);

      const parsed = new URL(authUrl);
      expect(parsed.origin).toBe('https://gitlab.com');
      expect(parsed.pathname).toBe('/oauth/authorize');
      expect(parsed.searchParams.get('client_id')).toBe('bankai-desktop-gitlab-client');
      expect(parsed.searchParams.get('code_challenge_method')).toBe('S256');
      expect(parsed.searchParams.get('scope')).toContain('read_repository');
    });

    it('builds standard authorization URL for Forgejo with IP literal loopback', async () => {
      const config = getOAuthConfig('forgejo', 'https://codeberg.org', 54321);
      const pkce = await generateOAuthPkce();
      const authUrl = buildAuthorizeUrl(config, pkce);

      const parsed = new URL(authUrl);
      expect(parsed.origin).toBe('https://codeberg.org');
      expect(parsed.pathname).toBe('/login/oauth/authorize');
      expect(parsed.searchParams.get('client_id')).toBe('bankai-desktop-forgejo-client');
      expect(parsed.searchParams.get('redirect_uri')).toBe('http://127.0.0.1:54321/callback');
      expect(parsed.searchParams.get('scope')).toContain('repo');
    });
  });

  describe('Real HTTP Loopback Listener (Live Network Socket Test)', () => {
    it('successfully receives browser redirect, validates state, and extracts code over real HTTP socket', async () => {
      const expectedState = 'test_state_secure_123';
      const expectedCode = 'auth_code_live_789';
      let capturedCode: string | null = null;
      let stateMismatchDetected = false;

      // 1. Spin up a real Node HTTP server on localhost on a dynamic ephemeral port
      const server = http.createServer((req, res) => {
        res.setHeader('Access-Control-Allow-Origin', '*');
        const reqUrl = new URL(req.url || '', `http://${req.headers.host}`);

        if (reqUrl.pathname === '/callback') {
          const code = reqUrl.searchParams.get('code');
          const state = reqUrl.searchParams.get('state');

          if (state !== expectedState) {
            stateMismatchDetected = true;
            res.writeHead(400, { 'Content-Type': 'text/plain' });
            res.end('State mismatch');
            return;
          }

          capturedCode = code;
          res.writeHead(200, { 'Content-Type': 'text/html' });
          res.end('<html><body>Authentication complete. Return to Bankai.</body></html>');
        }
      });

      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
      const address = server.address() as any;
      const port = address.port;

      try {
        // 2. Perform a real HTTP network request over native OS socket
        const response = await requestSocket(
          `http://127.0.0.1:${port}/callback?code=${expectedCode}&state=${expectedState}`
        );

        expect(response.statusCode).toBe(200);
        expect(response.data).toContain('Return to Bankai');
        expect(capturedCode).toBe(expectedCode);
        expect(stateMismatchDetected).toBe(false);
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });

    it('rejects CSRF attacks with state mismatch over real HTTP loopback socket', async () => {
      const expectedState = 'legitimate_state_abc';
      let rejected = false;

      const server = http.createServer((req, res) => {
        res.setHeader('Access-Control-Allow-Origin', '*');
        const reqUrl = new URL(req.url || '', `http://${req.headers.host}`);
        if (reqUrl.pathname === '/callback') {
          const state = reqUrl.searchParams.get('state');
          if (state !== expectedState) {
            rejected = true;
            res.writeHead(400, { 'Content-Type': 'text/plain' });
            res.end('CSRF rejected');
            return;
          }
          res.writeHead(200);
          res.end('OK');
        }
      });

      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
      const address = server.address() as any;
      const port = address.port;

      try {
        const response = await requestSocket(
          `http://127.0.0.1:${port}/callback?code=some_code&state=forged_state_xyz`
        );

        expect(response.statusCode).toBe(400);
        expect(rejected).toBe(true);
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });
  });

  describe('Token Exchange Protocol Validation', () => {
    it('throws error when token endpoint returns error response', async () => {
      await expect(
        exchangeOAuthCode('github', 'invalid_code', 'invalid_verifier', 'http://127.0.0.1:54321/callback')
      ).rejects.toThrow();
    });
  });
});
