import { describe, it, expect } from 'vitest';
import {
  computeContributorProgression,
  evaluateToolPermission,
  parsePolicyRules,
  serializePolicyRules,
  validateAuthorshipText,
} from '@/features/policy/policyEngine';
import type { ContributionProfileRecord } from '@/features/backend/types';

function makeProfile(overrides: Partial<ContributionProfileRecord> = {}): ContributionProfileRecord {
  return {
    id: 'prof-1',
    projectId: 'proj-1',
    policyTier: 'strict',
    allowAiCommitText: false,
    allowAiPrText: false,
    sourcePath: 'CONTRIBUTING.md',
    rulesJson: '{}',
    updatedAt: Date.now(),
    ...overrides,
  };
}

describe('Policy Rule Engine, Tool Firewall & Soft Leveling (Phase 6)', () => {
  it('enforces the Human Authorship firewall and per-repo blocked tools', () => {
    const strictProfile = makeProfile({
      rulesJson: serializePolicyRules({
        strictHumanAuthorship: true,
        blockedTools: ['dispatch_subagent'],
        blockedPatterns: ['WIP DO NOT MERGE'],
      }),
    });

    // Write/commit mutations are unconditionally blocked
    expect(evaluateToolPermission('write_file', {}, strictProfile).allowed).toBe(false);
    expect(evaluateToolPermission('git_commit', {}, strictProfile).allowed).toBe(false);

    // External MCP calls are blocked under strict tier
    expect(evaluateToolPermission('mcp:github_create_pr', {}, strictProfile).allowed).toBe(false);

    // Explicitly blocked read tool inside rulesJson is rejected
    const blockedSubagent = evaluateToolPermission('dispatch_subagent', {}, strictProfile);
    expect(blockedSubagent.allowed).toBe(false);
    expect(blockedSubagent.reason).toContain('explicitly blocked');

    // Allowed read-only tools pass
    expect(evaluateToolPermission('read_file', { path: 'src/lib.rs' }, strictProfile).allowed).toBe(true);
    expect(parsePolicyRules(strictProfile).blockedPatterns).toEqual(['WIP DO NOT MERGE']);
  });

  it('screens commit and PR descriptions against AI attribution and custom blocked patterns', () => {
    const strictProfile = makeProfile({
      policyTier: 'strict',
      rulesJson: JSON.stringify({ blockedPatterns: ['TMP_HACK'] }),
    });

    expect(validateAuthorshipText('', strictProfile, 'commit').allowed).toBe(false);
    expect(
      validateAuthorshipText(
        'refactor(mempool): tighten package fee limit checks\n\nCo-Authored-By: Claude <noreply@anthropic.com>',
        strictProfile,
        'commit'
      )
    ).toMatchObject({
      allowed: false,
      policyTier: 'strict',
    });

    expect(
      validateAuthorshipText('Fix TMP_HACK in validation', strictProfile, 'commit')
    ).toMatchObject({
      allowed: false,
    });

    expect(
      validateAuthorshipText(
        'mempool: validate ancestor package fee bump boundaries',
        strictProfile,
        'commit'
      )
    ).toMatchObject({
      allowed: true,
      issues: [],
    });

    // Permissive profile downgrades AI co-author match to a non-blocking warning when allowed
    const permissive = makeProfile({
      policyTier: 'permissive',
      allowAiCommitText: true,
      allowAiPrText: true,
    });
    const permissiveCheck = validateAuthorshipText(
      'docs: clarify readme\n\nGenerated with Gemini',
      permissive,
      'commit'
    );
    expect(permissiveCheck.allowed).toBe(true);
    expect(permissiveCheck.issues[0].severity).toBe('warning');
  });

  it('computes dynamic contributor progression tiers from real activity signals', () => {
    expect(
      computeContributorProgression({
        projectCount: 1,
        chatTurns: 1,
        testsPassed: 0,
        commitsReviewed: 0,
      })
    ).toMatchObject({
      level: 'New contributor',
      nextLevel: 'Explorer',
    });

    expect(
      computeContributorProgression({
        projectCount: 2,
        chatTurns: 6,
        testsPassed: 1,
        commitsReviewed: 0,
      })
    ).toMatchObject({
      level: 'Explorer',
      score: 53,
      nextLevel: 'Active contributor',
    });

    expect(
      computeContributorProgression({
        projectCount: 3,
        chatTurns: 25,
        testsPassed: 10,
        commitsReviewed: 3,
      })
    ).toMatchObject({
      level: 'Maintainer peer',
      nextLevel: null,
    });
  });
});
