export type GitForgeType = 'github' | 'gitlab' | 'forgejo';

export type GitAuthMethod = 'oauth' | 'pat';

export interface GitAccountProfile {
  id: string;
  provider: GitForgeType;
  authMethod: GitAuthMethod;
  instanceUrl: string;
  username: string;
  displayName?: string;
  email?: string;
  avatarUrl?: string;
  token: string;
  scopes: string[];
  connectedAt: string;
}

export interface ValidationSuccess {
  isValid: true;
  profile: {
    username: string;
    displayName?: string;
    email?: string;
    avatarUrl?: string;
    scopes: string[];
  };
}

export interface ValidationFailure {
  isValid: false;
  error: {
    code:
      | 'INVALID_CREDENTIALS'
      | 'INSUFFICIENT_SCOPES'
      | 'NETWORK_ERROR'
      | 'INVALID_INSTANCE_URL'
      | 'HUMAN_VERIFICATION_REQUIRED';
    message: string;
    details?: string;
  };
}

export type GitValidationResult = ValidationSuccess | ValidationFailure;

export interface IGitForgeClient {
  readonly provider: GitForgeType;
  readonly defaultInstanceUrl: string;
  
  validateToken(token: string, instanceUrl?: string): Promise<GitValidationResult>;
  getRequiredScopes(): string[];
}

export interface OAuthPkcePair {
  codeVerifier: string;
  codeChallenge: string;
  state: string;
}

export interface OAuthConfig {
  clientId: string;
  authorizeUrl: string;
  tokenUrl: string;
  scopes: string[];
  redirectUri: string;
}

export interface OAuthCallbackResult {
  code: string;
  state: string;
}
