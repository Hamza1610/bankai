import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import http from 'http';
import { Workspace, WorkspaceService } from '@/components/workspace/Workspace';
import type { AiPartnerService } from '@/components/workspace/AiPartnerPanel';
import type { VerifiedLlmConfig } from '@/components/setup/Step3AiProvider';
import type {
  ChatMessageRecord,
  ChatSessionRecord,
  ContributionProfileRecord,
  FileTreeNode,
  ProjectRecord,
} from '@/features/backend/types';

async function startMockLlmEndpoint(
  onRequestBody: (parsedBody: any) => string
): Promise<{ url: string; close: () => Promise<void> }> {
  const server = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    let body = '';
    req.on('data', (chunk) => {
      body += chunk.toString();
    });
    req.on('end', () => {
      const parsed = JSON.parse(body || '{}');
      const replyContent = onRequestBody(parsed);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          model: parsed.model || 'custom-llm',
          choices: [{ message: { content: replyContent } }],
        })
      );
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address() as { port: number };
  return {
    url: `http://127.0.0.1:${address.port}/v1`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

const sampleCode = [
  '// Fee estimation for package relay',
  'CAmount CalculatePackageFee(const Package& package) {',
  '  if (package.empty()) return 0;',
  '  CAmount total = 0;',
  '  return total;',
  '}',
].join('\n');

const sampleTree: FileTreeNode[] = [
  {
    name: 'src',
    relativePath: 'src',
    isDir: true,
    children: [
      {
        name: 'validation.cpp',
        relativePath: 'src/validation.cpp',
        isDir: false,
        children: [],
      },
    ],
  },
];

function makeProject(): ProjectRecord {
  return {
    id: 'p1',
    name: 'bitcoin/bitcoin',
    localPath: '/tmp/bitcoin',
    remoteUrl: 'https://github.com/bitcoin/bitcoin.git',
    provider: 'github',
    isGitRepo: true,
    activeBranch: 'master',
    status: 'ready',
    isActive: true,
    astSymbolCount: 1,
    lastOpenedAt: Date.now(),
    createdAt: Date.now(),
  };
}

function makeStrictProfile(): ContributionProfileRecord {
  return {
    id: 'prof1',
    projectId: 'p1',
    policyTier: 'strict',
    allowAiCommitText: false,
    allowAiPrText: false,
    sourcePath: 'CONTRIBUTING.md',
    rulesJson: '{}',
    updatedAt: Date.now(),
  };
}

describe('AiPartnerPanel & Real-Time Editor Synchronization (Phase 4)', () => {
  it('sends grounded prompt to live HTTP LLM, dispatches highlight_range to CodeEditor, and supports New chat', async () => {
    let capturedSystemPrompt = '';
    const server = await startMockLlmEndpoint((body) => {
      capturedSystemPrompt = body.messages?.[0]?.content || '';
      return [
        'CalculatePackageFee checks package.empty() at line 3 and sums fees cleanly.',
        '<bankai_action>{"type":"highlight_range","path":"src/validation.cpp","startLine":2,"endLine":4,"reason":"fee calculation"}</bankai_action>',
      ].join('\n');
    });

    const sessionsStore: ChatSessionRecord[] = [];
    const messagesStore: ChatMessageRecord[] = [];

    const workspaceService: WorkspaceService = {
      readProjectTree: vi.fn().mockResolvedValue(sampleTree),
      readWorkspaceFile: vi.fn().mockResolvedValue(sampleCode),
      writeWorkspaceFile: vi.fn().mockResolvedValue(undefined),
      searchWorkspaceText: vi.fn().mockResolvedValue([]),
      gitWorkspaceStatus: vi.fn().mockResolvedValue([]),
      gitFileDiff: vi.fn().mockResolvedValue('+ return total;'),
      indexProject: vi.fn().mockResolvedValue({
        projectId: 'p1',
        filesScanned: 1,
        filesUpdated: 1,
        totalSymbols: 1,
        totalEdges: 0,
        durationMs: 5,
      }),
      queryIndexedSymbols: vi.fn().mockResolvedValue([
        {
          id: 'sym-1',
          projectId: 'p1',
          fileId: 'f1',
          relativePath: 'src/validation.cpp',
          symbolName: 'CalculatePackageFee',
          kind: 'function',
          signature: 'CAmount CalculatePackageFee(const Package& package)',
          startLine: 2,
          endLine: 6,
        },
      ]),
      listOpenTabs: vi.fn().mockResolvedValue([]),
      upsertOpenTab: vi.fn().mockResolvedValue([]),
      closeOpenTab: vi.fn().mockResolvedValue([]),
    };

    const aiService: AiPartnerService = {
      listChatSessions: vi.fn().mockImplementation(async () => sessionsStore),
      createChatSession: vi.fn().mockImplementation(async (projectId, title, mode, linkedFile, start, end) => {
        const s: ChatSessionRecord = {
          id: `sess-${sessionsStore.length + 1}`,
          projectId,
          title,
          mode,
          linkedFile: linkedFile ?? null,
          linkedStartLine: start ?? null,
          linkedEndLine: end ?? null,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        sessionsStore.unshift(s);
        return s;
      }),
      listChatMessages: vi.fn().mockImplementation(async (sid) =>
        messagesStore.filter((m) => m.sessionId === sid)
      ),
      appendChatMessage: vi.fn().mockImplementation(
        async (sessionId, role, personaMode, modelUsed, content, actionsJson, contexts) => {
          const msg: ChatMessageRecord = {
            id: `msg-${messagesStore.length + 1}`,
            sessionId,
            role,
            personaMode,
            modelUsed,
            content,
            actionsJson,
            contexts,
            createdAt: Date.now(),
          };
          messagesStore.push(msg);
          return msg;
        }
      ),
      queryIndexedSymbols: workspaceService.queryIndexedSymbols,
      getSymbolReferences: vi.fn().mockResolvedValue([]),
      getGitDiff: workspaceService.gitFileDiff,
    };

    const llmConfig: VerifiedLlmConfig = {
      provider: 'custom',
      endpointUrl: server.url,
      apiKey: 'local-key',
      selectedModel: 'deepseek-r1',
      explanationModel: 'deepseek-r1',
      voicePartnerMode: 'External / Custom TTS',
      voiceSupported: false,
    };

    try {
      render(
        <Workspace
          project={makeProject()}
          profile={makeStrictProfile()}
          llmConfig={llmConfig}
          onOpenProject={() => {}}
          onOpenSettings={() => {}}
          service={workspaceService}
          aiPartnerService={aiService}
        />
      );

      await waitFor(() => {
        expect(screen.getByText('validation.cpp')).toBeInTheDocument();
      });

      // Open Context picker and verify indexed symbol suggestion can be attached
      fireEvent.click(screen.getByRole('button', { name: /Context/i }));
      await waitFor(() => {
        expect(screen.getByText(/CalculatePackageFee \(src\/validation\.cpp:2\)/i)).toBeInTheDocument();
      });
      fireEvent.click(screen.getByText(/CalculatePackageFee \(src\/validation\.cpp:2\)/i));
      expect(screen.getByText('sym:CalculatePackageFee')).toBeInTheDocument();

      // Send prompt to live local HTTP LLM endpoint
      const input = screen.getByPlaceholderText(/Ask about code or an issue/i);
      fireEvent.change(input, {
        target: { value: 'Walk me through CalculatePackageFee' },
      });
      fireEvent.click(screen.getByRole('button', { name: /Send/i }));

      await waitFor(() => {
        expect(
          screen.getByText(/CalculatePackageFee checks package\.empty\(\) at line 3/i)
        ).toBeInTheDocument();
      });

      // Verify strict policy & symbol index grounded the real LLM prompt
      expect(capturedSystemPrompt).toContain('INVIOLABLE HUMAN AUTHORSHIP INVARIANT');
      expect(capturedSystemPrompt).toContain('CalculatePackageFee [function] in src/validation.cpp:2-6');

      // Verify highlight_range action automatically opened src/validation.cpp and highlighted lines 2-4!
      await waitFor(() => {
        expect(screen.getByRole('tab', { name: /validation\.cpp/i })).toBeInTheDocument();
        expect(screen.getByText('lines 2–4')).toBeInTheDocument();
      });
      expect(screen.getByRole('button', { name: 'validation.cpp:2-4' })).toBeInTheDocument();

      // Verify Mic reports missing audio capture cleanly instead of faking listening
      fireEvent.click(screen.getByRole('button', { name: /Start microphone/i }));
      await waitFor(() => {
        expect(screen.getByRole('alert')).toHaveTextContent(/Audio capture API is unavailable/i);
      });

      // Verify New chat starts a fresh persisted thread
      fireEvent.click(screen.getByRole('button', { name: /New chat/i }));
      await waitFor(() => {
        expect(screen.getByText('New walkthrough')).toBeInTheDocument();
      });
    } finally {
      await server.close();
    }
  });
});
