import axios from 'axios';
import { GitForgeType, OAuthConfig, OAuthPkcePair } from './types';

/**
 * Base64URL encoding without padding
 */
export function base64UrlEncode(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/**
 * Generate a cryptographically secure random string
 */
export function generateRandomString(length: number = 64): string {
  const charset = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  const randomValues = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(randomValues);
  } else {
    // Node.js fallback
    const nodeCrypto = require('crypto');
    const bytes = nodeCrypto.randomBytes(length);
    for (let i = 0; i < length; i++) {
      randomValues[i] = bytes[i];
    }
  }
  let result = '';
  for (let i = 0; i < length; i++) {
    result += charset[randomValues[i] % charset.length];
  }
  return result;
}

/**
 * Generate PKCE Code Verifier (RFC 7636)
 */
export function generateCodeVerifier(length: number = 64): string {
  return generateRandomString(Math.max(43, Math.min(128, length)));
}

/**
 * Derive PKCE Code Challenge (SHA-256 base64url encoded)
 */
export async function generateCodeChallenge(verifier: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(verifier);

  if (typeof crypto !== 'undefined' && crypto.subtle && crypto.subtle.digest) {
    const hash = await crypto.subtle.digest('SHA-256', data);
    return base64UrlEncode(hash);
  } else {
    // Node.js fallback
    const nodeCrypto = require('crypto');
    const hash = nodeCrypto.createHash('sha256').update(data).digest();
    return hash
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  }
}

/**
 * Generate complete PKCE verification pair + state
 */
export async function generateOAuthPkce(): Promise<OAuthPkcePair> {
  const codeVerifier = generateCodeVerifier(64);
  const codeChallenge = await generateCodeChallenge(codeVerifier);
  const state = generateRandomString(32);

  return {
    codeVerifier,
    codeChallenge,
    state,
  };
}

/**
 * Default OAuth configurations for supported providers
 */
export function getOAuthConfig(
  provider: GitForgeType,
  instanceUrl?: string,
  port: number = 54321
): OAuthConfig {
  const redirectUri = `http://127.0.0.1:${port}/callback`;

  switch (provider) {
    case 'github':
      return {
        clientId: 'bankai-desktop-app',
        authorizeUrl: 'https://github.com/login/oauth/authorize',
        tokenUrl: 'https://github.com/login/oauth/access_token',
        scopes: ['repo', 'read:org', 'user:email'],
        redirectUri,
      };

    case 'gitlab': {
      const base = (instanceUrl || 'https://gitlab.com').replace(/\/+$/, '');
      return {
        clientId: 'bankai-desktop-gitlab-client',
        authorizeUrl: `${base}/oauth/authorize`,
        tokenUrl: `${base}/oauth/token`,
        scopes: ['read_user', 'api', 'read_repository'],
        redirectUri,
      };
    }

    case 'forgejo': {
      const base = (instanceUrl || 'https://codeberg.org').replace(/\/+$/, '');
      return {
        clientId: 'bankai-desktop-forgejo-client',
        authorizeUrl: `${base}/login/oauth/authorize`,
        tokenUrl: `${base}/login/oauth/access_token`,
        scopes: ['read:user', 'repo'],
        redirectUri,
      };
    }

    default:
      throw new Error(`Unsupported provider: ${provider}`);
  }
}

/**
 * Construct browser authorization URL
 */
export function buildAuthorizeUrl(config: OAuthConfig, pkce: OAuthPkcePair): string {
  const url = new URL(config.authorizeUrl);
  url.searchParams.set('client_id', config.clientId);
  url.searchParams.set('redirect_uri', config.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', config.scopes.join(' '));
  url.searchParams.set('state', pkce.state);
  url.searchParams.set('code_challenge', pkce.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');

  return url.toString();
}

/**
 * Exchange Authorization Code for Access Token
 */
export async function exchangeOAuthCode(
  provider: GitForgeType,
  code: string,
  codeVerifier: string,
  redirectUri: string,
  instanceUrl?: string,
  clientSecret?: string
): Promise<{ accessToken: string; scopes: string[]; tokenType?: string }> {
  const config = getOAuthConfig(provider, instanceUrl);

  if (provider === 'github') {
    const payload: Record<string, string> = {
      client_id: config.clientId,
      code,
      redirect_uri: redirectUri,
      code_verifier: codeVerifier,
    };
    if (clientSecret) {
      payload.client_secret = clientSecret;
    }

    const response = await axios.post(config.tokenUrl, payload, {
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      timeout: 10000,
    });

    if (response.data.error) {
      throw new Error(response.data.error_description || response.data.error);
    }

    const scopes = response.data.scope
      ? response.data.scope.split(',').map((s: string) => s.trim())
      : [];

    return {
      accessToken: response.data.access_token,
      scopes,
      tokenType: response.data.token_type,
    };
  }

  // GitLab & Forgejo: application/x-www-form-urlencoded with grant_type=authorization_code
  const params = new URLSearchParams();
  params.set('client_id', config.clientId);
  params.set('grant_type', 'authorization_code');
  params.set('code', code);
  params.set('redirect_uri', redirectUri);
  params.set('code_verifier', codeVerifier);
  if (clientSecret) {
    params.set('client_secret', clientSecret);
  }

  const response = await axios.post(config.tokenUrl, params.toString(), {
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    timeout: 10000,
  });

  if (response.data.error) {
    throw new Error(response.data.error_description || response.data.error);
  }

  const scopes = response.data.scope
    ? response.data.scope.split(' ').map((s: string) => s.trim())
    : [];

  return {
    accessToken: response.data.access_token,
    scopes,
    tokenType: response.data.token_type,
  };
}
