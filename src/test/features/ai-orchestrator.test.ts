import { describe, it, expect } from 'vitest';
import {
  parseWorkspaceActions,
  resolveWorkspaceActionPath,
  validateWorkspaceAction,
} from '@/features/ai-orchestrator/actions';
import { buildGroundedPartnerMessages } from '@/features/ai-orchestrator/promptBuilder';
import type { ContributionProfileRecord, ProjectRecord } from '@/features/backend/types';

describe('AI Orchestrator (Action Parser & Policy Prompt Grounding)', () => {
  it('parses bankai_action directives cleanly and strips raw tags from display text', () => {
    const raw = [
      'Sums fees across a package for relay.',
      '<bankai_action>{"type":"highlight_range","path":"src/validation.cpp","startLine":144,"endLine":148,"reason":"fee loop"}</bankai_action>',
      'Also see helper at src/validation.cpp:152.',
    ].join('\n');

    const parsed = parseWorkspaceActions(raw);
    expect(parsed.displayText).not.toContain('<bankai_action>');
    expect(parsed.displayText).toContain('Sums fees across a package for relay.');
    expect(parsed.actions).toHaveLength(2);
    expect(parsed.actions[0]).toEqual({
      type: 'highlight_range',
      path: 'src/validation.cpp',
      startLine: 144,
      endLine: 148,
      reason: 'fee loop',
    });
    expect(parsed.actions[1]).toEqual({
      type: 'highlight_range',
      path: 'src/validation.cpp',
      startLine: 152,
      endLine: 152,
    });
  });

  it('rejects hallucinated file paths and clamps line bounds to real file lengths', () => {
    const known = ['src/validation.cpp', 'src/fee_tests.cpp'];
    const lineCounts = { 'src/validation.cpp': 160, 'src/fee_tests.cpp': 40 };

    expect(resolveWorkspaceActionPath('validation.cpp', known)).toBe('src/validation.cpp');
    expect(resolveWorkspaceActionPath('src/nonexistent.cpp', known)).toBeNull();

    const hallucinated = validateWorkspaceAction(
      { type: 'highlight_range', path: 'src/fake.cpp', startLine: 1, endLine: 5 },
      known,
      lineCounts
    );
    expect(hallucinated).toBeNull();

    const clamped = validateWorkspaceAction(
      { type: 'highlight_range', path: 'validation.cpp', startLine: 144, endLine: 999 },
      known,
      lineCounts
    );
    expect(clamped).toEqual({
      type: 'highlight_range',
      path: 'src/validation.cpp',
      startLine: 144,
      endLine: 160,
      reason: undefined,
    });
  });

  it('builds grounded system prompts with strict Human Authorship invariant, symbols, and numbered file lines', () => {
    const project: ProjectRecord = {
      id: 'p1',
      name: 'bitcoin/bitcoin',
      localPath: '/tmp/bitcoin',
      remoteUrl: null,
      provider: 'github',
      isGitRepo: true,
      activeBranch: 'master',
      status: 'ready',
      isActive: true,
      astSymbolCount: 1,
      lastOpenedAt: 0,
      createdAt: 0,
    };
    const profile: ContributionProfileRecord = {
      id: 'prof1',
      projectId: 'p1',
      policyTier: 'strict',
      allowAiCommitText: false,
      allowAiPrText: false,
      sourcePath: 'CONTRIBUTING.md',
      rulesJson: '{}',
      updatedAt: 0,
    };

    const msgs = buildGroundedPartnerMessages({
      project,
      profile,
      mode: 'critical',
      userPrompt: 'Walk me through CalculatePackageFee.',
      history: [],
      activeFile: {
        relativePath: 'src/validation.cpp',
        fileName: 'validation.cpp',
        content: 'line1\nline2',
        savedContent: 'line1\nline2',
        isDirty: false,
        cursorLine: 1,
      },
      attachedContexts: [],
      relevantSymbols: [
        {
          id: 's1',
          projectId: 'p1',
          fileId: 'f1',
          relativePath: 'src/validation.cpp',
          symbolName: 'CalculatePackageFee',
          kind: 'function',
          signature: 'CAmount CalculatePackageFee()',
          startLine: 143,
          endLine: 150,
        },
      ],
      symbolCallers: [
        {
          id: 'e1',
          projectId: 'p1',
          relativePath: 'src/validation.cpp',
          targetSymbolName: 'CalculatePackageFee',
          edgeKind: 'call',
          lineNumber: 152,
        },
      ],
    });

    expect(msgs[0].role).toBe('system');
    expect(msgs[0].content).toContain('INVIOLABLE HUMAN AUTHORSHIP INVARIANT');
    expect(msgs[0].content).toContain('STRICT AI Policy');
    expect(msgs[0].content).toContain('CRITICAL PARTNER mode');
    expect(msgs[0].content).toContain('CalculatePackageFee [function] in src/validation.cpp:143-150');
    expect(msgs[0].content).toContain('referenced at src/validation.cpp:152');
    expect(msgs[0].content).toContain('1: line1');
    expect(msgs[1]).toEqual({ role: 'user', content: 'Walk me through CalculatePackageFee.' });
  });
});
