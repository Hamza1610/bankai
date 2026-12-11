import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import http from 'http';
import { Workspace, WorkspaceService } from '@/components/workspace/Workspace';
import { AiPartnerPanel, AiPartnerService } from '@/components/workspace/AiPartnerPanel';
import type { VerifiedLlmConfig } from '@/components/setup/Step3AiProvider';
import type { SttEngine, SttListenOptions, TtsEngine, TtsSpeakOptions } from '@/features/voice/audioPipeline';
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

    const onOpenSettings = vi.fn();

    try {
      render(
        <Workspace
          project={makeProject()}
          profile={makeStrictProfile()}
          llmConfig={llmConfig}
          onOpenProject={() => {}}
          onOpenSettings={onOpenSettings}
          service={workspaceService}
          aiPartnerService={aiService}
        />
      );

      await waitFor(() => {
        expect(screen.getByText('validation.cpp')).toBeInTheDocument();
      });

      // Switch unified Agent mode selector (Teach -> Critical) & open Voice settings shortcut
      expect(screen.queryByLabelText('Voice Partner mode')).not.toBeInTheDocument();
      fireEvent.change(screen.getByLabelText('Agent mode'), {
        target: { value: 'critical' },
      });
      expect((screen.getByLabelText('Agent mode') as HTMLSelectElement).value).toBe('critical');

      fireEvent.click(screen.getByRole('button', { name: 'Voice settings' }));
      expect(onOpenSettings).toHaveBeenCalledWith('voice');

      // Open Add file picker and verify indexed symbol + external file reference can be attached
      fireEvent.click(screen.getByRole('button', { name: 'Add file' }));
      await waitFor(() => {
        expect(screen.getByText(/CalculatePackageFee \(src\/validation\.cpp:2\)/i)).toBeInTheDocument();
      });
      fireEvent.click(screen.getByText(/CalculatePackageFee \(src\/validation\.cpp:2\)/i));
      expect(screen.getByText('sym:CalculatePackageFee')).toBeInTheDocument();

      const externalFile = new File(['const refNote = 42;'], 'design-notes.txt', {
        type: 'text/plain',
      });
      fireEvent.change(screen.getByLabelText('Upload external reference file'), {
        target: { files: [externalFile] },
      });
      expect(await screen.findByText('ref:design-notes.txt')).toBeInTheDocument();

      // Send prompt to live local HTTP LLM endpoint via icon-only Send button
      const input = screen.getByPlaceholderText(/Ask about code or an issue/i);
      fireEvent.change(input, {
        target: { value: 'Walk me through CalculatePackageFee' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Send message' }));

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

describe('AiPartnerPanel Continuous Voice Loop, Visualizer, Device Routing & Push-to-Talk (Stage 5.4a)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function createMinimalAiService(): AiPartnerService {
    const sessionsStore: ChatSessionRecord[] = [];
    const messagesStore: ChatMessageRecord[] = [];
    return {
      listChatSessions: vi.fn().mockImplementation(async () => sessionsStore),
      createChatSession: vi.fn().mockImplementation(async (projectId, title, mode) => {
        const s: ChatSessionRecord = {
          id: `sess-${sessionsStore.length + 1}`,
          projectId,
          title,
          mode,
          linkedFile: null,
          linkedStartLine: null,
          linkedEndLine: null,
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
      queryIndexedSymbols: vi.fn().mockResolvedValue([]),
      getSymbolReferences: vi.fn().mockResolvedValue([]),
      getGitDiff: vi.fn().mockResolvedValue(''),
    };
  }

  it('routes deviceId, displays level meter, auto-sends speech, guards echo during TTS, supports barge-in, and re-arms continuous listening', async () => {
    const server = await startMockLlmEndpoint(() => 'Here is the fee calculation explanation.');
    const getUserMedia = vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] });
    vi.stubGlobal('navigator', {
      ...globalThis.navigator,
      mediaDevices: {
        enumerateDevices: vi.fn().mockResolvedValue([
          { kind: 'audioinput', deviceId: 'usb-mic-1', label: 'Studio USB Mic' },
          { kind: 'audiooutput', deviceId: 'desk-spk-2', label: 'Desk Headphones' },
        ]),
        getUserMedia,
      },
    });

    let activeSttOptions: SttListenOptions | null = null;
    const sttStartSpy = vi.fn().mockImplementation((opts: SttListenOptions) => {
      activeSttOptions = opts;
      return true;
    });
    const sttStopSpy = vi.fn().mockImplementation(() => {
      activeSttOptions?.onEnd?.();
    });
    const mockStt: SttEngine = {
      id: 'browser-speech',
      label: 'Mock STT',
      isAvailable: () => true,
      start: sttStartSpy,
      stop: sttStopSpy,
    };

    let activeTtsOptions: TtsSpeakOptions | null = null;
    const ttsSpeakSpy = vi.fn().mockImplementation((_text: string, opts?: TtsSpeakOptions) => {
      activeTtsOptions = opts ?? null;
    });
    const ttsStopSpy = vi.fn();
    const mockTts: TtsEngine = {
      id: 'browser-speech',
      label: 'Mock TTS',
      isAvailable: () => true,
      speak: ttsSpeakSpy,
      stop: ttsStopSpy,
    };

    const onUpdateAudio = vi.fn();
    const llmConfig: VerifiedLlmConfig = {
      provider: 'custom',
      endpointUrl: server.url,
      apiKey: 'local-key',
      selectedModel: 'deepseek-r1',
      explanationModel: 'deepseek-r1',
      voicePartnerMode: 'Speech bridge',
      voiceSupported: true,
    };

    try {
      render(
        <AiPartnerPanel
          project={makeProject()}
          profile={makeStrictProfile()}
          llmConfig={llmConfig}
          fileTree={sampleTree}
          openTabs={[]}
          activeFile={null}
          highlightRange={null}
          audioPreferences={{
            voiceGuidanceEnabled: true,
            micOffByDefault: true,
            audioInputDevice: 'Studio USB Mic',
            audioOutputDevice: 'Desk Headphones',
            pushToTalkShortcut: 'Alt + M',
          }}
          onUpdateAudioPreferences={onUpdateAudio}
          ttsEngine={mockTts}
          sttEngine={mockStt}
          onOpenAndHighlight={() => {}}
          onOpenSettings={() => {}}
          onCollapsePanel={() => {}}
          service={createMinimalAiService()}
        />
      );

      // Verify in-panel Audio settings popover was moved out to Settings
      expect(screen.queryByRole('button', { name: 'Audio settings' })).not.toBeInTheDocument();

      // Start hands-free continuous mic -> routes exact deviceId + renders RMS meter
      fireEvent.click(screen.getByRole('button', { name: 'Start microphone' }));
      await waitFor(() => {
        expect(sttStartSpy).toHaveBeenCalledTimes(1);
        expect(getUserMedia).toHaveBeenCalledWith({ audio: { deviceId: { exact: 'usb-mic-1' } } });
      });
      expect(screen.getByRole('meter', { name: 'Microphone level meter' })).toBeInTheDocument();

      // Emit finalized user speech -> auto-sends turn to live LLM, pauses mic for echo guard, and speaks reply to chosen speaker
      activeSttOptions!.onFinal!('Explain fee logic');

      await waitFor(() => {
        expect(screen.getByText('Here is the fee calculation explanation.')).toBeInTheDocument();
        expect(ttsSpeakSpy).toHaveBeenCalledWith(
          'Here is the fee calculation explanation.',
          expect.objectContaining({ outputDeviceId: 'Desk Headphones' })
        );
      });
      expect(sttStopSpy).toHaveBeenCalled();

      // Finish TTS playback -> continuous loop re-arms STT automatically
      activeTtsOptions!.onEnd!();
      await waitFor(() => {
        expect(sttStartSpy).toHaveBeenCalledTimes(2);
      });

      // Trigger another reply so Stop speaking barge-in button can cancel playback immediately
      activeSttOptions!.onFinal!('Tell me more');
      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Stop speaking' })).toBeInTheDocument();
      });
      fireEvent.click(screen.getByRole('button', { name: 'Stop speaking' }));
      expect(ttsStopSpy).toHaveBeenCalled();
    } finally {
      await server.close();
    }
  });

  it('captures and dispatches prompt via Push-to-Talk keydown/keyup shortcut', async () => {
    const server = await startMockLlmEndpoint(() => 'Push-to-talk response confirmed.');
    let activeSttOptions: SttListenOptions | null = null;
    const sttStartSpy = vi.fn().mockImplementation((opts: SttListenOptions) => {
      activeSttOptions = opts;
      return true;
    });
    const sttStopSpy = vi.fn().mockImplementation(() => {
      activeSttOptions?.onEnd?.();
    });
    const mockStt: SttEngine = {
      id: 'browser-speech',
      label: 'Mock STT',
      isAvailable: () => true,
      start: sttStartSpy,
      stop: sttStopSpy,
    };

    localStorage.setItem('bankai.voiceMode', 'push-to-talk');
    try {
      render(
        <AiPartnerPanel
          project={makeProject()}
          profile={makeStrictProfile()}
          llmConfig={{
            provider: 'custom',
            endpointUrl: server.url,
            apiKey: 'local-key',
            selectedModel: 'deepseek-r1',
            explanationModel: 'deepseek-r1',
            voicePartnerMode: 'Speech bridge',
            voiceSupported: true,
          }}
          fileTree={sampleTree}
          openTabs={[]}
          activeFile={null}
          highlightRange={null}
          audioPreferences={{
            voiceGuidanceEnabled: true,
            pushToTalkShortcut: 'Alt + M',
          }}
          sttEngine={mockStt}
          onOpenAndHighlight={() => {}}
          onOpenSettings={() => {}}
          onCollapsePanel={() => {}}
          service={createMinimalAiService()}
        />
      );

      fireEvent.keyDown(window, { key: 'm', code: 'KeyM', altKey: true });
      await waitFor(() => expect(sttStartSpy).toHaveBeenCalledTimes(1));

      // Repeat keydown while holding must not re-trigger
      fireEvent.keyDown(window, { key: 'm', code: 'KeyM', altKey: true, repeat: true });
      expect(sttStartSpy).toHaveBeenCalledTimes(1);

      activeSttOptions!.onFinal!('Summarize relay validation');
      fireEvent.keyUp(window, { key: 'm', code: 'KeyM', altKey: true });

      await waitFor(() => {
        expect(screen.getByText('Push-to-talk response confirmed.')).toBeInTheDocument();
      });
    } finally {
      localStorage.removeItem('bankai.voiceMode');
      await server.close();
    }
  });

  it('runs multi-hop coordinator tools, surfaces background subagent jobs, and supports Stop cancellation', async () => {
    let requestNum = 0;
    const server = await startMockLlmEndpoint((parsed) => {
      requestNum += 1;
      const messages = parsed.messages as Array<{ role: string; content: string }>;
      // Background subagent summarizer prompt starts with "You are a read-only explorer subagent."
      if (messages[0]?.content?.includes('read-only explorer subagent')) {
        return 'Checked src/validation.cpp:1-2 safely.';
      }
      if (requestNum === 1) {
        return [
          'Checking the file first.',
          '<bankai_tool>{"tool":"read_file","args":{"path":"src/validation.cpp","startLine":1,"endLine":4}}</bankai_tool>',
          '<bankai_tool>{"tool":"dispatch_subagent","args":{"role":"explorer","task":"Audit package fee edge cases","targetPath":"src/validation.cpp"}}</bankai_tool>',
        ].join('\n');
      }
      return [
        'Verified fee loop from file.',
        '<bankai_action>{"type":"highlight_range","path":"src/validation.cpp","startLine":2,"endLine":4}</bankai_action>',
      ].join('\n');
    });

    const onOpenAndHighlight = vi.fn();
    const baseService = createMinimalAiService();
    const toolService: AiPartnerService = {
      ...baseService,
      readWorkspaceFile: vi.fn(async () => sampleCode),
    };

    try {
      render(
        <AiPartnerPanel
          project={makeProject()}
          profile={makeStrictProfile()}
          llmConfig={{
            provider: 'custom',
            endpointUrl: server.url,
            apiKey: 'local-key',
            selectedModel: 'deepseek-r1',
            explanationModel: 'deepseek-r1',
            voicePartnerMode: 'Speech bridge',
            voiceSupported: false,
          }}
          fileTree={sampleTree}
          openTabs={[]}
          activeFile={null}
          highlightRange={null}
          onOpenAndHighlight={onOpenAndHighlight}
          onOpenSettings={() => {}}
          onCollapsePanel={() => {}}
          service={toolService}
        />
      );

      fireEvent.change(screen.getByPlaceholderText(/Ask about code or an issue/i), {
        target: { value: 'Verify package fee implementation' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Send message' }));

      await waitFor(() => {
        expect(screen.getByText('Verified fee loop from file.')).toBeInTheDocument();
      });

      expect(toolService.readWorkspaceFile).toHaveBeenCalledWith(
        '/tmp/bitcoin',
        'src/validation.cpp'
      );
      expect(onOpenAndHighlight).toHaveBeenCalledWith('src/validation.cpp', 2, 4);
      await waitFor(() => {
        expect(screen.getByText(/Background Agents \(1\)/i)).toBeInTheDocument();
      });

      // Expand background agent inbox tray and inspect job details
      fireEvent.click(screen.getByRole('button', { name: /Background Agents \(1\)/i }));
      expect(screen.getByText(/Audit package fee edge cases/i)).toBeInTheDocument();
    } finally {
      await server.close();
    }
  });

  it('cancels an in-flight coordinator turn cleanly when Stop is clicked', async () => {
    let releaseResponse: () => void = () => {};
    const server = http.createServer((req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Headers', '*');
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }
      releaseResponse = () => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            model: 'deepseek-r1',
            choices: [{ message: { content: 'Should not appear after stop.' } }],
          })
        );
      };
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address() as { port: number };

    try {
      render(
        <AiPartnerPanel
          project={makeProject()}
          profile={makeStrictProfile()}
          llmConfig={{
            provider: 'custom',
            endpointUrl: `http://127.0.0.1:${address.port}/v1`,
            apiKey: 'local-key',
            selectedModel: 'deepseek-r1',
            explanationModel: 'deepseek-r1',
            voicePartnerMode: 'Speech bridge',
            voiceSupported: false,
          }}
          fileTree={sampleTree}
          openTabs={[]}
          activeFile={null}
          highlightRange={null}
          onOpenAndHighlight={() => {}}
          onOpenSettings={() => {}}
          onCollapsePanel={() => {}}
          service={createMinimalAiService()}
        />
      );

      fireEvent.change(screen.getByPlaceholderText(/Ask about code or an issue/i), {
        target: { value: 'Hang until stopped' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Send message' }));

      const stopBtn = await screen.findByRole('button', { name: 'Stop generation' });
      fireEvent.click(stopBtn);

      await waitFor(() => {
        expect(screen.queryByRole('button', { name: 'Stop generation' })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Send message' })).toBeInTheDocument();
      });

      releaseResponse();
      expect(screen.queryByText('Should not appear after stop.')).not.toBeInTheDocument();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
