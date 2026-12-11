import { describe, it, expect, vi } from 'vitest';
import {
  parseWorkspaceActions,
  resolveWorkspaceActionPath,
  validateWorkspaceAction,
} from '@/features/ai-orchestrator/actions';
import { createSubagentJobInbox } from '@/features/ai-orchestrator/jobInbox';
import { buildGroundedPartnerMessages } from '@/features/ai-orchestrator/promptBuilder';
import {
  executeCoordinatorTool,
  MAX_TOOL_HOPS,
  maskStreamingDirectives,
  parseToolCalls,
  runBoundedCoordinatorTurn,
  ToolRuntimeContext,
} from '@/features/ai-orchestrator/toolRegistry';
import type { ILlmProviderClient } from '@/features/ai-providers';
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

  it('parses bankai_tool directives, masks partial markup, and enforces read-only repo bounds', async () => {
    const partial = 'Inspecting file <bankai_tool>{"tool":"read_file"';
    expect(maskStreamingDirectives(partial)).toBe('Inspecting file ');

    const parsed = parseToolCalls(
      'Checking\n<bankai_tool>{"tool":"read_file","args":{"path":"src/validation.cpp","startLine":1,"endLine":5}}</bankai_tool>\nDone.'
    );
    expect(parsed.displayText).toBe('Checking\n\nDone.');
    expect(parsed.calls).toEqual([
      { tool: 'read_file', args: { path: 'src/validation.cpp', startLine: 1, endLine: 5 } },
    ]);

    const ctx: ToolRuntimeContext = {
      projectId: 'p1',
      projectRoot: '/tmp/repo',
      knownFiles: ['src/validation.cpp'],
      openTabs: [],
      readWorkspaceFile: vi.fn(async (_root, path) => `${path} line 1\n${path} line 2`),
      searchWorkspaceText: vi.fn(async () => [
        { relativePath: 'src/validation.cpp', lineNumber: 2, lineText: 'CAmount fee = 10;' },
      ]),
      queryIndexedSymbols: vi.fn(async () => []),
      getSymbolReferences: vi.fn(async () => []),
      gitWorkspaceStatus: vi.fn(async () => [{ relativePath: 'src/validation.cpp', status: 'modified' }]),
      gitFileDiff: vi.fn(async () => '+CAmount fee = 10;'),
    };

    const rejected = await executeCoordinatorTool(
      { tool: 'read_file', args: { path: '../../etc/passwd' } },
      ctx
    );
    expect(rejected.ok).toBe(false);

    const readOk = await executeCoordinatorTool(
      { tool: 'read_file', args: { path: 'validation.cpp', startLine: 1, endLine: 2 } },
      ctx
    );
    expect(readOk.ok).toBe(true);
    expect(readOk.output).toContain('1: src/validation.cpp line 1');

    const gitOk = await executeCoordinatorTool({ tool: 'git_status', args: {} }, ctx);
    expect(gitOk.ok).toBe(true);
    expect(gitOk.output).toContain('modified src/validation.cpp');
  });

  it('runs a bounded multi-hop coordinator turn and caps infinite tool loops at MAX_TOOL_HOPS', async () => {
    let turnCount = 0;
    const mockClient: ILlmProviderClient = {
      provider: 'custom',
      defaultEndpoint: 'http://localhost:1/v1',
      testConnection: vi.fn(),
      listModels: vi.fn(),
      getDefaultRoleMapping: vi.fn(),
      sendChat: vi.fn(),
      streamChat: vi.fn(async ({ messages }) => {
        turnCount += 1;
        if (turnCount === 1) {
          return {
            success: true as const,
            model: 'mock-model',
            latencyMs: 5,
            content:
              'Let me check.\n<bankai_tool>{"tool":"search_code","args":{"query":"CalculatePackageFee"}}</bankai_tool>',
          };
        }
        const lastMsg = messages[messages.length - 1]?.content || '';
        expect(lastMsg).toContain('<bankai_tool_result tool="search_code" ok="true">');
        return {
          success: true as const,
          model: 'mock-model',
          latencyMs: 5,
          content: 'Found `CalculatePackageFee` cleanly at `src/validation.cpp:143`.',
        };
      }),
    };

    const statuses: Array<string | null> = [];
    const ctx: ToolRuntimeContext = {
      projectId: 'p1',
      projectRoot: '/tmp/repo',
      knownFiles: ['src/validation.cpp'],
      openTabs: [],
      searchWorkspaceText: vi.fn(async () => [
        { relativePath: 'src/validation.cpp', lineNumber: 143, lineText: 'CAmount CalculatePackageFee()' },
      ]),
      queryIndexedSymbols: vi.fn(async () => []),
      getSymbolReferences: vi.fn(async () => []),
      gitFileDiff: vi.fn(async () => ''),
    };

    const result = await runBoundedCoordinatorTurn({
      client: mockClient,
      apiKey: 'k',
      model: 'mock-model',
      endpointUrl: 'http://localhost:1/v1',
      messages: [{ role: 'user', content: 'Where is CalculatePackageFee?' }],
      toolContext: ctx,
      onToolStatus: (s) => statuses.push(s),
    });

    expect(result.success).toBe(true);
    expect(turnCount).toBe(2);
    expect(result.toolHistory).toHaveLength(1);
    expect(result.toolHistory[0].tool).toBe('search_code');
    expect(statuses).toContain('Running search_code...');
    expect(statuses.at(-1)).toBeNull();

    // Verify bounded cap when a misbehaving model never stops requesting tools
    let loopCalls = 0;
    const runawayClient: ILlmProviderClient = {
      provider: 'custom',
      defaultEndpoint: 'http://localhost:1/v1',
      testConnection: vi.fn(),
      listModels: vi.fn(),
      getDefaultRoleMapping: vi.fn(),
      sendChat: vi.fn(),
      streamChat: vi.fn(async () => {
        loopCalls += 1;
        return {
          success: true as const,
          model: 'mock-model',
          latencyMs: 5,
          content: '<bankai_tool>{"tool":"git_status","args":{}}</bankai_tool>Checking again.',
        };
      }),
    };
    const boundedRes = await runBoundedCoordinatorTurn({
      client: runawayClient,
      apiKey: 'k',
      model: 'mock-model',
      endpointUrl: 'http://localhost:1/v1',
      messages: [{ role: 'user', content: 'Check status' }],
      toolContext: ctx,
    });
    expect(boundedRes.success).toBe(true);
    expect(loopCalls).toBe(MAX_TOOL_HOPS);
  });

  it('manages SubagentJobInbox async completion, Ollama single-GPU preemption, and prompt injection', async () => {
    const inbox = createSubagentJobInbox();
    inbox.setCoordinatorBusy(true, true);

    const ctx: ToolRuntimeContext = {
      projectId: 'p1',
      projectRoot: '/tmp/repo',
      knownFiles: ['src/validation.cpp'],
      openTabs: [],
      readWorkspaceFile: vi.fn(async () => 'CAmount CalculatePackageFee() { return 0; }'),
      searchWorkspaceText: vi.fn(async () => [
        { relativePath: 'src/validation.cpp', lineNumber: 1, lineText: 'CAmount CalculatePackageFee()' },
      ]),
      queryIndexedSymbols: vi.fn(async () => []),
      getSymbolReferences: vi.fn(async () => []),
      gitFileDiff: vi.fn(async () => ''),
    };

    const job = inbox.enqueue({
      role: 'explorer',
      task: 'Inspect CalculatePackageFee',
      targetPath: 'src/validation.cpp',
      toolContext: ctx,
    });

    // While coordinator holds Ollama single-GPU lock, job stays queued without blocking
    expect(inbox.listJobs()[0].status).toBe('queued');

    // Release GPU turn -> subagent runs to completion asynchronously
    inbox.setCoordinatorBusy(false, true);
    await vi.waitFor(() => {
      expect(inbox.listJobs()[0].status).toBe('completed');
    });

    const pending = inbox.getPendingResults();
    expect(pending).toHaveLength(1);
    expect(pending[0].id).toBe(job.id);

    const msgs = buildGroundedPartnerMessages({
      project: {
        id: 'p1',
        name: 'bitcoin/bitcoin',
        localPath: '/tmp/bitcoin',
        remoteUrl: '',
        provider: 'github',
        isGitRepo: true,
        activeBranch: 'master',
        status: 'ready',
        isActive: true,
        astSymbolCount: 1,
        lastOpenedAt: 0,
        createdAt: 0,
      },
      profile: null,
      mode: 'teach',
      userPrompt: 'What did you find?',
      history: [],
      activeFile: null,
      attachedContexts: [],
      relevantSymbols: [],
      symbolCallers: [],
      subagentInboxResults: pending.map((p) => ({
        id: p.id,
        role: p.role,
        task: p.task,
        findings: p.findings,
      })),
    });
    expect(msgs[0].content).toContain('<subagent_result id="job-1" role="explorer"');
    expect(msgs[0].content).toContain('READ-ONLY CODEBASE TOOLS');

    inbox.markAcknowledged([job.id]);
    expect(inbox.getPendingResults()).toHaveLength(0);
  });

  it('blocks tools listed in contribution profile blockedTools via Policy Firewall', async () => {
    const blockedCtx: ToolRuntimeContext = {
      projectId: 'p1',
      projectRoot: '/tmp/repo',
      profile: {
        id: 'prof-locked',
        projectId: 'p1',
        policyTier: 'strict',
        allowAiCommitText: false,
        allowAiPrText: false,
        sourcePath: 'CONTRIBUTING.md',
        rulesJson: JSON.stringify({ blockedTools: ['search_code'] }),
        updatedAt: Date.now(),
      },
      knownFiles: ['src/validation.cpp'],
      openTabs: [],
      searchWorkspaceText: vi.fn(async () => []),
      queryIndexedSymbols: vi.fn(async () => []),
      getSymbolReferences: vi.fn(async () => []),
      gitFileDiff: vi.fn(async () => ''),
    };

    const res = await executeCoordinatorTool(
      { tool: 'search_code', args: { query: 'fee' } },
      blockedCtx
    );
    expect(res.ok).toBe(false);
    expect(res.summary).toContain('blocked by policy');
    expect(blockedCtx.searchWorkspaceText).not.toHaveBeenCalled();
  });

  it('gates external MCP tool calls behind Phase 6 Policy Firewall and executes cleanly when permitted', async () => {
    const mcpSpy = vi.fn(async () => 'Issue #42: Validate mempool limits');

    // Under strict tier, external MCP tools are blocked automatically
    const strictRes = await executeCoordinatorTool(
      {
        tool: 'mcp_call',
        args: { server: 'github', name: 'lookup_issue', arguments: { number: 42 } },
      },
      {
        projectId: 'p1',
        projectRoot: '/tmp/repo',
        profile: {
          id: 'prof-strict',
          projectId: 'p1',
          policyTier: 'strict',
          allowAiCommitText: false,
          allowAiPrText: false,
          sourcePath: 'CONTRIBUTING.md',
          rulesJson: '{}',
          updatedAt: Date.now(),
        },
        knownFiles: [],
        openTabs: [],
        queryIndexedSymbols: vi.fn(async () => []),
        getSymbolReferences: vi.fn(async () => []),
        gitFileDiff: vi.fn(async () => ''),
        callMcpTool: mcpSpy,
      }
    );
    expect(strictRes.ok).toBe(false);
    expect(strictRes.output).toContain('blocked under strict contribution policy');
    expect(mcpSpy).not.toHaveBeenCalled();

    // Under standard tier, permitted MCP calls execute and include tool schema in prompt
    const standardRes = await executeCoordinatorTool(
      {
        tool: 'mcp_call',
        args: { server: 'github', name: 'lookup_issue', arguments: { number: 42 } },
      },
      {
        projectId: 'p1',
        projectRoot: '/tmp/repo',
        profile: {
          id: 'prof-std',
          projectId: 'p1',
          policyTier: 'standard',
          allowAiCommitText: false,
          allowAiPrText: false,
          sourcePath: null,
          rulesJson: '{}',
          updatedAt: Date.now(),
        },
        knownFiles: [],
        openTabs: [],
        queryIndexedSymbols: vi.fn(async () => []),
        getSymbolReferences: vi.fn(async () => []),
        gitFileDiff: vi.fn(async () => ''),
        callMcpTool: mcpSpy,
      }
    );
    expect(standardRes.ok).toBe(true);
    expect(standardRes.output).toContain('Issue #42');
    expect(mcpSpy).toHaveBeenCalledWith('github', 'lookup_issue', '{"number":42}');

    const msgs = buildGroundedPartnerMessages({
      project: {
        id: 'p1',
        name: 'bitcoin/bitcoin',
        localPath: '/tmp/bitcoin',
        remoteUrl: '',
        provider: 'github',
        isGitRepo: true,
        activeBranch: 'master',
        status: 'ready',
        isActive: true,
        astSymbolCount: 1,
        lastOpenedAt: 0,
        createdAt: 0,
      },
      profile: null,
      mode: 'peer',
      userPrompt: 'Check issue 42',
      history: [],
      activeFile: null,
      attachedContexts: [],
      relevantSymbols: [],
      symbolCallers: [],
      mcpTools: [
        {
          serverId: 'mcp-1',
          serverName: 'github',
          name: 'lookup_issue',
          description: 'Fetches issue metadata',
          inputSchemaJson: '{}',
        },
      ],
    });
    expect(msgs[0].content).toContain('EXTERNAL MCP BRIDGE TOOLS');
    expect(msgs[0].content).toContain('server="github" name="lookup_issue"');
  });
});
