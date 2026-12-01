import { GitForgeType, IGitForgeClient } from './types';
import { GitHubClient } from './github';
import { GitLabClient } from './gitlab';
import { ForgejoClient } from './forgejo';

export * from './types';
export * from './github';
export * from './gitlab';
export * from './forgejo';
export * from './oauth';

const clients: Record<GitForgeType, IGitForgeClient> = {
  github: new GitHubClient(),
  gitlab: new GitLabClient(),
  forgejo: new ForgejoClient(),
};

export function getGitForgeClient(provider: GitForgeType): IGitForgeClient {
  const client = clients[provider];
  if (!client) {
    throw new Error(`Unsupported git forge provider: "${provider}"`);
  }
  return client;
}
