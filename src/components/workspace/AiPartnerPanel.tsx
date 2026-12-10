import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUp,
  Bot,
  ChevronDown,
  Code2,
  FileCode2,
  GitCompare,
  Loader2,
  Mic,
  MicOff,
  MoreHorizontal,
  Plus,
  Sparkles,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import type { VerifiedLlmConfig } from '@/components/setup/Step3AiProvider';
import { getLlmProviderClient } from '@/features/ai-providers';
import {
  parseWorkspaceActions,
  validateWorkspaceAction,
  WorkspaceAction,
} from '@/features/ai-orchestrator/actions';
import { createSubagentJobInbox, SubagentJob } from '@/features/ai-orchestrator/jobInbox';
import { buildGroundedPartnerMessages } from '@/features/ai-orchestrator/promptBuilder';
import {
  maskStreamingDirectives,
  runBoundedCoordinatorTurn,
  stripCompletedToolTags,
  ToolRuntimeContext,
} from '@/features/ai-orchestrator/toolRegistry';
import {
  createBrowserSpeechStt,
  createBrowserSpeechTts,
  createSpeechQueue,
  enumerateAudioDevices,
  matchesPushToTalkRelease,
  matchesPushToTalkShortcut,
  MicStreamHandle,
  resolveAudioInputConstraint,
  SpeechQueueController,
  startMicStream,
  SttEngine,
  takeUnspokenSpeech,
  TtsEngine,
} from '@/features/voice/audioPipeline';
import { createPiperTtsEngine } from '@/features/voice/piperTts';
import { createWhisperSttEngine } from '@/features/voice/whisperStt';
import { backendApi, isTauriRuntime } from '@/features/backend/tauriApi';
import type {
  ChatContextItem,
  ChatMessageRecord,
  ChatSessionRecord,
  ContributionProfileRecord,
  FileTreeNode,
  GitStatusEntry,
  IndexedSymbolRecord,
  PartnerMode,
  ProjectRecord,
  SearchMatch,
  SymbolEdgeRecord,
} from '@/features/backend/types';
import type { HighlightRange, OpenEditorTab } from '@/features/workspace/types';

export interface AiPartnerService {
  listChatSessions: (projectId: string) => Promise<ChatSessionRecord[]>;
  createChatSession: (
    projectId: string,
    title: string,
    mode: PartnerMode,
    linkedFile?: string | null,
    linkedStartLine?: number | null,
    linkedEndLine?: number | null
  ) => Promise<ChatSessionRecord>;
  listChatMessages: (sessionId: string) => Promise<ChatMessageRecord[]>;
  appendChatMessage: (
    sessionId: string,
    role: 'user' | 'partner',
    personaMode: PartnerMode,
    modelUsed: string | null,
    content: string,
    actionsJson: string,
    contexts: ChatContextItem[]
  ) => Promise<ChatMessageRecord>;
  queryIndexedSymbols: (projectId: string, query: string) => Promise<IndexedSymbolRecord[]>;
  getSymbolReferences: (projectId: string, symbolName: string) => Promise<SymbolEdgeRecord[]>;
  readFileLinesCount?: (relativePath: string) => number | undefined;
  readWorkspaceFile?: (projectRoot: string, relativePath: string) => Promise<string>;
  searchWorkspaceText?: (
    projectRoot: string,
    query: string,
    maxResults?: number
  ) => Promise<SearchMatch[]>;
  gitWorkspaceStatus?: (projectRoot: string) => Promise<GitStatusEntry[]>;
  getGitDiff: (projectRoot: string, relativePath: string) => Promise<string>;
}

export const defaultAiPartnerService: AiPartnerService = {
  listChatSessions: (projectId) =>
    isTauriRuntime() ? backendApi.listChatSessions(projectId) : Promise.resolve([]),
  createChatSession: (projectId, title, mode, linkedFile = null, start = null, end = null) =>
    isTauriRuntime()
      ? backendApi.createChatSession(projectId, title, mode, linkedFile, start, end)
      : Promise.resolve({
          id: `local-session-${Date.now()}`,
          projectId,
          title,
          mode,
          linkedFile: linkedFile ?? null,
          linkedStartLine: start ?? null,
          linkedEndLine: end ?? null,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        }),
  listChatMessages: (sessionId) =>
    isTauriRuntime() ? backendApi.listChatMessages(sessionId) : Promise.resolve([]),
  appendChatMessage: (sessionId, role, personaMode, modelUsed, content, actionsJson, contexts) =>
    isTauriRuntime()
      ? backendApi.appendChatMessage(
          sessionId,
          role,
          personaMode,
          modelUsed,
          content,
          actionsJson,
          contexts
        )
      : Promise.resolve({
          id: `local-msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          sessionId,
          role,
          personaMode,
          modelUsed,
          content,
          actionsJson,
          contexts,
          createdAt: Date.now(),
        }),
  queryIndexedSymbols: (projectId, query) =>
    isTauriRuntime() ? backendApi.queryIndexedSymbols(projectId, query, 20) : Promise.resolve([]),
  getSymbolReferences: (projectId, symbolName) =>
    isTauriRuntime()
      ? backendApi.getSymbolReferences(projectId, symbolName)
      : Promise.resolve([]),
  readWorkspaceFile: (projectRoot, relativePath) =>
    isTauriRuntime() ? backendApi.readWorkspaceFile(projectRoot, relativePath) : Promise.resolve(''),
  searchWorkspaceText: (projectRoot, query, maxResults = 25) =>
    isTauriRuntime()
      ? backendApi.searchWorkspaceText(projectRoot, query, maxResults)
      : Promise.resolve([]),
  gitWorkspaceStatus: (projectRoot) =>
    isTauriRuntime() ? backendApi.gitWorkspaceStatus(projectRoot) : Promise.resolve([]),
  getGitDiff: (projectRoot, relativePath) =>
    isTauriRuntime() ? backendApi.gitFileDiff(projectRoot, relativePath) : Promise.resolve(''),
};

function flattenFilePaths(nodes: FileTreeNode[]): string[] {
  const out: string[] = [];
  for (const n of nodes) {
    if (n.isDir) {
      out.push(...flattenFilePaths(n.children));
    } else {
      out.push(n.relativePath);
    }
  }
  return out;
}

interface AttachedContext extends ChatContextItem {
  snippet?: string;
}

export interface AudioPreferencesInput {
  voiceGuidanceEnabled?: boolean;
  micOffByDefault?: boolean;
  audioInputDevice?: string;
  audioOutputDevice?: string;
  pushToTalkShortcut?: string;
}

export interface AiPartnerPanelProps {
  project: ProjectRecord;
  profile: ContributionProfileRecord | null;
  llmConfig: VerifiedLlmConfig | null;
  fileTree: FileTreeNode[];
  openTabs: OpenEditorTab[];
  activeFile: OpenEditorTab | null;
  highlightRange: HighlightRange | null;
  initialPartnerMode?: PartnerMode;
  audioPreferences?: AudioPreferencesInput;
  onUpdateAudioPreferences?: (patch: Partial<AudioPreferencesInput>) => void;
  voicePackReady?: boolean;
  voiceGreetingSeq?: number;
  ttsEngine?: TtsEngine;
  sttEngine?: SttEngine;
  pendingContextRequest?: {
    relativePath: string;
    startLine: number;
    endLine: number;
    seq: number;
  } | null;
  onOpenAndHighlight: (relativePath: string, startLine: number, endLine?: number) => void;
  onOpenSettings: () => void;
  onCollapsePanel: () => void;
  service?: AiPartnerService;
}

export const AiPartnerPanel: React.FC<AiPartnerPanelProps> = ({
  project,
  profile,
  llmConfig,
  fileTree,
  openTabs,
  activeFile,
  highlightRange,
  initialPartnerMode = 'teach',
  audioPreferences,
  onUpdateAudioPreferences,
  voicePackReady = false,
  voiceGreetingSeq = 0,
  ttsEngine: customTtsEngine,
  sttEngine: customSttEngine,
  pendingContextRequest,
  onOpenAndHighlight,
  onOpenSettings,
  onCollapsePanel,
  service = defaultAiPartnerService,
}) => {
  const [sessions, setSessions] = useState<ChatSessionRecord[]>([]);
  const [activeSession, setActiveSession] = useState<ChatSessionRecord | null>(null);
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [partnerMode, setPartnerMode] = useState<PartnerMode>(initialPartnerMode);

  useEffect(() => {
    setPartnerMode(initialPartnerMode);
  }, [initialPartnerMode]);

  const [promptInput, setPromptInput] = useState('');
  const [attachedContexts, setAttachedContexts] = useState<AttachedContext[]>([]);
  const [showContextMenu, setShowContextMenu] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showAudioMenu, setShowAudioMenu] = useState(false);
  const [symbolSuggestions, setSymbolSuggestions] = useState<IndexedSymbolRecord[]>([]);

  const [isSending, setIsSending] = useState(false);
  const [liveReply, setLiveReply] = useState<string | null>(null);
  const [toolStatus, setToolStatus] = useState<string | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const [subagentJobs, setSubagentJobs] = useState<SubagentJob[]>([]);
  const [showSubagentTray, setShowSubagentTray] = useState(false);
  const jobInboxRef = useRef(createSubagentJobInbox());

  const voicePackReadyRef = useRef(voicePackReady);
  voicePackReadyRef.current = voicePackReady;

  const resolvedTtsEngine = useMemo(() => {
    if (customTtsEngine) return customTtsEngine;
    if (voicePackReady) {
      return createPiperTtsEngine({ isPackReady: () => Boolean(voicePackReadyRef.current) });
    }
    return createBrowserSpeechTts();
  }, [customTtsEngine, voicePackReady]);

  const resolvedSttEngine = useMemo(() => {
    if (customSttEngine) return customSttEngine;
    if (voicePackReady) {
      return createWhisperSttEngine({ isPackReady: () => Boolean(voicePackReadyRef.current) });
    }
    return createBrowserSpeechStt();
  }, [customSttEngine, voicePackReady]);

  const [voiceMode, setVoiceMode] = useState<'guidance' | 'push-to-talk' | 'text-only'>(() => {
    if (audioPreferences?.voiceGuidanceEnabled === false) return 'text-only';
    if (audioPreferences?.voiceGuidanceEnabled === true) return 'guidance';
    return llmConfig?.voiceSupported ? 'guidance' : 'text-only';
  });
  const [localInputDevice, setLocalInputDevice] = useState(
    audioPreferences?.audioInputDevice || 'System microphone'
  );
  const [localOutputDevice, setLocalOutputDevice] = useState(
    audioPreferences?.audioOutputDevice || 'System speakers'
  );
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [sttDetail, setSttDetail] = useState<string | null>(null);
  const [lastHeardTranscript, setLastHeardTranscript] = useState<string | null>(null);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [audioError, setAudioError] = useState<string | null>(null);
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [audioOutputs, setAudioOutputs] = useState<MediaDeviceInfo[]>([]);

  const feedEndRef = useRef<HTMLDivElement>(null);
  const micStreamHandleRef = useRef<MicStreamHandle | null>(null);
  const speechQueueRef = useRef<SpeechQueueController | null>(null);
  const continuousWantedRef = useRef(false);
  const sttActiveRef = useRef(false);
  const listenEpochRef = useRef(0);
  const pttActiveRef = useRef(false);
  const pttPendingFlushRef = useRef(false);
  const pttBufferRef = useRef('');
  const unmountedRef = useRef(false);
  const activeStreamAbortRef = useRef<AbortController | null>(null);
  const voiceModeRef = useRef(voiceMode);
  const localInputDeviceRef = useRef(localInputDevice);
  const shortcutRef = useRef(audioPreferences?.pushToTalkShortcut || 'Hold Space');
  const submitPromptRef = useRef<(rawPrompt: string) => Promise<void>>(async () => {});
  const startListeningRef = useRef<(continuousRearm?: boolean) => Promise<void>>(async () => {});

  voiceModeRef.current = voiceMode;
  localInputDeviceRef.current = localInputDevice;
  shortcutRef.current = audioPreferences?.pushToTalkShortcut || 'Hold Space';

  useEffect(() => {
    if (audioPreferences?.audioInputDevice) {
      setLocalInputDevice(audioPreferences.audioInputDevice);
    }
  }, [audioPreferences?.audioInputDevice]);

  useEffect(() => {
    if (audioPreferences?.audioOutputDevice) {
      setLocalOutputDevice(audioPreferences.audioOutputDevice);
    }
  }, [audioPreferences?.audioOutputDevice]);

  useEffect(() => {
    speechQueueRef.current?.setOutputDevice(localOutputDevice);
  }, [localOutputDevice]);

  useEffect(() => {
    if (audioPreferences?.voiceGuidanceEnabled === false) {
      setVoiceMode('text-only');
    } else if (audioPreferences?.voiceGuidanceEnabled === true && voiceModeRef.current === 'text-only') {
      setVoiceMode('guidance');
    }
  }, [audioPreferences?.voiceGuidanceEnabled]);

  // Load persisted sessions for active project
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const list = await service.listChatSessions(project.id);
        if (!active) return;
        setSessions(list);
        if (list.length > 0) {
          setActiveSession(list[0]);
          setPartnerMode(list[0].mode);
          const msgs = await service.listChatMessages(list[0].id);
          if (active) setMessages(msgs);
        } else {
          setActiveSession(null);
          setMessages([]);
        }
      } catch {
        // Fresh empty thread
      }
    })();
    return () => {
      active = false;
    };
  }, [project.id, service]);

  // Attach context automatically when triggered from CodeEditor "Ask Partner"
  useEffect(() => {
    if (!pendingContextRequest) return;
    const { relativePath, startLine, endLine } = pendingContextRequest;
    const targetTab = openTabs.find((t) => t.relativePath === relativePath);
    const snippet = targetTab
      ? targetTab.content
          .split('\n')
          .slice(startLine - 1, endLine)
          .map((l, idx) => `${startLine + idx}: ${l}`)
          .join('\n')
      : undefined;

    const label = `${relativePath.split('/').pop()}:${startLine}-${endLine}`;
    setAttachedContexts((prev) => {
      if (prev.some((c) => c.label === label)) return prev;
      return [
        ...prev,
        {
          contextKind: 'selection',
          relativePath,
          startLine,
          endLine,
          label,
          snippet,
        },
      ];
    });
  }, [pendingContextRequest, openTabs]);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView?.({ behavior: 'smooth' });
  }, [messages.length]);

  const stopCaptureHardware = useCallback((preserveContinuousIntent = false) => {
    listenEpochRef.current += 1;
    if (!preserveContinuousIntent) {
      continuousWantedRef.current = false;
    }
    if (sttActiveRef.current) {
      sttActiveRef.current = false;
      resolvedSttEngine.stop();
    }
    if (micStreamHandleRef.current) {
      micStreamHandleRef.current.stop();
      micStreamHandleRef.current = null;
    }
    setIsListening(false);
    setMicLevel(0);
    setSttDetail(null);
    setInterimTranscript('');
  }, [resolvedSttEngine]);

  useEffect(() => {
    const queue = createSpeechQueue(resolvedTtsEngine, {
      outputDeviceId: localOutputDevice,
      onQueueStart: () => {
        setIsSpeaking(true);
        // Self-echo guard: pause microphone capture while Partner is speaking.
        if (sttActiveRef.current || micStreamHandleRef.current) {
          stopCaptureHardware(true);
        }
      },
      onQueueEnd: () => {
        setIsSpeaking(false);
        if (
          !unmountedRef.current &&
          continuousWantedRef.current &&
          voiceModeRef.current === 'guidance'
        ) {
          void startListeningRef.current(true);
        }
      },
      onError: (msg) => setAudioError(msg),
    });
    speechQueueRef.current = queue;

    return () => {
      queue.cancelAll();
      if (speechQueueRef.current === queue) {
        speechQueueRef.current = null;
      }
    };
  }, [resolvedTtsEngine, stopCaptureHardware]);

  useEffect(() => {
    const inbox = jobInboxRef.current;
    setSubagentJobs(inbox.listJobs());
    const unsubscribe = inbox.subscribe((jobs) => {
      if (!unmountedRef.current) {
        setSubagentJobs(jobs);
      }
    });
    return () => {
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    jobInboxRef.current.cancelAll();
  }, [project.id]);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      activeStreamAbortRef.current?.abort();
      activeStreamAbortRef.current = null;
      jobInboxRef.current.cancelAll();
      stopCaptureHardware(false);
      speechQueueRef.current?.cancelAll();
    };
  }, [stopCaptureHardware]);

  useEffect(() => {
    if (voiceGreetingSeq > 0) {
      if (voiceModeRef.current === 'text-only') {
        setVoiceMode('guidance');
        voiceModeRef.current = 'guidance';
      }
      speechQueueRef.current?.enqueue('Bankai voice partner is ready.');
    }
  }, [voiceGreetingSeq]);

  const handleNewChat = async () => {
    activeStreamAbortRef.current?.abort();
    activeStreamAbortRef.current = null;
    setChatError(null);
    setLiveReply(null);
    setShowMoreMenu(false);
    const session = await service.createChatSession(
      project.id,
      'New walkthrough',
      partnerMode,
      activeFile?.relativePath || null,
      highlightRange?.startLine || null,
      highlightRange?.endLine || null
    );
    setSessions((prev) => [session, ...prev]);
    setActiveSession(session);
    setMessages([]);
  };

  const handleSelectSession = async (session: ChatSessionRecord) => {
    activeStreamAbortRef.current?.abort();
    activeStreamAbortRef.current = null;
    setLiveReply(null);
    setShowMoreMenu(false);
    setActiveSession(session);
    setPartnerMode(session.mode);
    const loaded = await service.listChatMessages(session.id);
    setMessages(loaded);
  };

  const dispatchValidatedActions = useCallback(
    (actions: WorkspaceAction[]) => {
      const knownFiles = flattenFilePaths(fileTree);
      // Include currently open tabs cleanly even if tree wasn't expanded deeply
      for (const tab of openTabs) {
        if (!knownFiles.includes(tab.relativePath)) {
          knownFiles.push(tab.relativePath);
        }
      }

      const maxLinesByPath: Record<string, number> = {};
      for (const tab of openTabs) {
        maxLinesByPath[tab.relativePath] = tab.content.split('\n').length;
      }

      const validated: WorkspaceAction[] = [];
      for (const action of actions) {
        const valid = validateWorkspaceAction(action, knownFiles, maxLinesByPath);
        if (!valid) continue;
        validated.push(valid);

        if (valid.type === 'open_file') {
          onOpenAndHighlight(valid.path, 1, 1);
        } else if (valid.type === 'scroll_to_line') {
          onOpenAndHighlight(valid.path, valid.line, valid.line);
        } else if (valid.type === 'highlight_range') {
          onOpenAndHighlight(valid.path, valid.startLine, valid.endLine);
        }
      }
      return validated;
    },
    [fileTree, openTabs, onOpenAndHighlight]
  );

  const handleStopSpeaking = () => {
    speechQueueRef.current?.cancelAll();
    setIsSpeaking(false);
  };

  const handleStopGeneration = () => {
    activeStreamAbortRef.current?.abort();
    activeStreamAbortRef.current = null;
    setToolStatus(null);
    setLiveReply(null);
    setIsSending(false);
  };

  const submitPromptText = async (rawPrompt: string) => {
    const prompt = rawPrompt.trim();
    if (!prompt || isSending) return;

    setChatError(null);
    if (!llmConfig || !llmConfig.selectedModel) {
      setChatError('No LLM provider configured yet. Configure one in Settings first.');
      return;
    }

    activeStreamAbortRef.current?.abort();
    const streamAbort = new AbortController();
    activeStreamAbortRef.current = streamAbort;

    setIsSending(true);
    let speechOwnsRearm = false;
    try {
      let currentSession = activeSession;
      if (!currentSession) {
        const title = prompt.length > 42 ? `${prompt.slice(0, 42)}...` : prompt;
        currentSession = await service.createChatSession(
          project.id,
          title,
          partnerMode,
          activeFile?.relativePath || null,
          highlightRange?.startLine || null,
          highlightRange?.endLine || null
        );
        setSessions((prev) => [currentSession!, ...prev]);
        setActiveSession(currentSession);
      }

      const contextsSnapshot = [...attachedContexts];
      let spokenLength = 0;
      const seenActionKeys = new Set<string>();
      const appliedActions: WorkspaceAction[] = [];

      const publishSpeech = (displayText: string, flush: boolean) => {
        if (voiceModeRef.current === 'text-only') return;
        const next = takeUnspokenSpeech(displayText, spokenLength, flush);
        spokenLength = next.spokenLength;
        if (!next.piece) return;
        const queue = speechQueueRef.current;
        queue?.enqueue(next.piece);
        if (queue?.isSpeaking()) speechOwnsRearm = true;
      };

      const userMsg = await service.appendChatMessage(
        currentSession.id,
        'user',
        partnerMode,
        llmConfig.selectedModel,
        prompt,
        '[]',
        contextsSnapshot.map(({ snippet: _s, ...c }) => c)
      );
      setMessages((prev) => [...prev, userMsg]);
      setPromptInput('');
      setAttachedContexts([]);
      setLiveReply('');
      setToolStatus(null);

      if (voiceModeRef.current === 'guidance' && continuousWantedRef.current) {
        stopCaptureHardware(true);
      }

      // Ground LLM with indexed symbols & call-site edges matching prompt tokens or active file
      const tokens = prompt
        .split(/[^A-Za-z0-9_]+/)
        .filter((t) => t.length >= 3)
        .slice(0, 3);
      let relevantSymbols: IndexedSymbolRecord[] = [];
      let symbolCallers: SymbolEdgeRecord[] = [];

      if (tokens.length > 0) {
        const symLists = await Promise.all(
          tokens.map((tok) => service.queryIndexedSymbols(project.id, tok).catch(() => []))
        );
        relevantSymbols = symLists.flat();
        if (relevantSymbols.length > 0) {
          symbolCallers = await service
            .getSymbolReferences(project.id, relevantSymbols[0].symbolName)
            .catch(() => []);
        }
      }

      const pendingInbox = jobInboxRef.current.getPendingResults();
      const groundedMessages = buildGroundedPartnerMessages({
        project,
        profile,
        mode: partnerMode,
        userPrompt: prompt,
        history: messages.map((m) => ({ role: m.role, content: m.content })),
        activeFile,
        attachedContexts: contextsSnapshot,
        relevantSymbols,
        symbolCallers,
        subagentInboxResults: pendingInbox.map((j) => ({
          id: j.id,
          role: j.role,
          task: j.task,
          findings: j.findings,
        })),
      });

      const knownFiles = flattenFilePaths(fileTree);
      for (const tab of openTabs) {
        if (!knownFiles.includes(tab.relativePath)) {
          knownFiles.push(tab.relativePath);
        }
      }

      const client = getLlmProviderClient(llmConfig.provider);
      const singleGpuPreempt = llmConfig.provider === 'ollama';
      jobInboxRef.current.setCoordinatorBusy(true, singleGpuPreempt);

      const toolContext: ToolRuntimeContext = {
        projectId: project.id,
        projectRoot: project.localPath,
        knownFiles,
        openTabs,
        readWorkspaceFile: service.readWorkspaceFile,
        searchWorkspaceText: service.searchWorkspaceText,
        queryIndexedSymbols: service.queryIndexedSymbols,
        getSymbolReferences: service.getSymbolReferences,
        gitWorkspaceStatus: service.gitWorkspaceStatus,
        gitFileDiff: service.getGitDiff,
        onDispatchSubagent: (role, task, targetPath) => {
          const created = jobInboxRef.current.enqueue({
            role,
            task,
            targetPath,
            toolContext: { ...toolContext, onDispatchSubagent: undefined },
            llm: {
              client,
              apiKey: llmConfig.apiKey,
              model: llmConfig.selectedModel,
              endpointUrl: llmConfig.endpointUrl,
              singleGpuPreempt,
            },
          });
          return created.id;
        },
      };

      const response = await runBoundedCoordinatorTurn({
        client,
        apiKey: llmConfig.apiKey,
        model: llmConfig.selectedModel,
        endpointUrl: llmConfig.endpointUrl,
        messages: groundedMessages,
        toolContext,
        signal: streamAbort.signal,
        onToolStatus: (status) => {
          if (!unmountedRef.current && !streamAbort.signal.aborted) {
            setToolStatus(status);
          }
        },
        onPartialDisplay: (displayText, actions) => {
          if (unmountedRef.current || streamAbort.signal.aborted) return;
          setLiveReply(displayText);
          const fresh = actions.filter((action) => {
            const key = JSON.stringify(action);
            if (seenActionKeys.has(key)) return false;
            seenActionKeys.add(key);
            return true;
          });
          if (fresh.length > 0) {
            appliedActions.push(...dispatchValidatedActions(fresh));
          }
          publishSpeech(displayText, false);
        },
      });

      if (unmountedRef.current || streamAbort.signal.aborted) {
        setLiveReply(null);
        setToolStatus(null);
        return;
      }

      if (!response.success) {
        setLiveReply(null);
        setToolStatus(null);
        setChatError(response.error?.message || 'Failed to get AI response.');
        return;
      }

      if (pendingInbox.length > 0) {
        jobInboxRef.current.markAcknowledged(pendingInbox.map((j) => j.id));
      }

      const finalParsed = parseWorkspaceActions(
        stripCompletedToolTags(maskStreamingDirectives(response.content))
      );
      const finalFresh = finalParsed.actions.filter((action) => {
        const key = JSON.stringify(action);
        if (seenActionKeys.has(key)) return false;
        seenActionKeys.add(key);
        return true;
      });
      if (finalFresh.length > 0) {
        appliedActions.push(...dispatchValidatedActions(finalFresh));
      }
      const cleanFinalText =
        finalParsed.displayText || stripCompletedToolTags(response.content);
      setLiveReply(cleanFinalText);
      publishSpeech(cleanFinalText, true);

      const partnerMsg = await service.appendChatMessage(
        currentSession.id,
        'partner',
        partnerMode,
        response.model,
        cleanFinalText || response.content,
        JSON.stringify(appliedActions),
        []
      );

      setLiveReply(null);
      setToolStatus(null);
      setMessages((prev) => [...prev, partnerMsg]);
    } catch (err: any) {
      if (!unmountedRef.current && !streamAbort.signal.aborted) {
        setLiveReply(null);
        setToolStatus(null);
        setChatError(typeof err === 'string' ? err : err?.message || 'Failed to get AI response.');
      }
    } finally {
      jobInboxRef.current.setCoordinatorBusy(false, llmConfig?.provider === 'ollama');
      setToolStatus(null);
      if (activeStreamAbortRef.current === streamAbort) {
        activeStreamAbortRef.current = null;
      }
      setIsSending(false);
      if (
        !unmountedRef.current &&
        !speechOwnsRearm &&
        continuousWantedRef.current &&
        voiceModeRef.current === 'guidance' &&
        !speechQueueRef.current?.isSpeaking()
      ) {
        void startListeningRef.current(true);
      }
    }
  };

  submitPromptRef.current = submitPromptText;

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    await submitPromptText(promptInput);
  };

  const startListeningSession = useCallback(
    async (_continuousRearm = false) => {
      setAudioError(null);
      const listenSessionEpoch = ++listenEpochRef.current;

      const { inputs, outputs } = await enumerateAudioDevices();
      if (inputs.length > 0) setAudioDevices(inputs);
      if (outputs.length > 0) setAudioOutputs(outputs);
      if (unmountedRef.current || listenSessionEpoch !== listenEpochRef.current) return;

      const preferredInput = localInputDeviceRef.current;
      const constraint = resolveAudioInputConstraint(preferredInput, inputs);
      const exactDeviceId =
        typeof constraint.audio === 'object' &&
        constraint.audio &&
        'deviceId' in constraint.audio &&
        typeof constraint.audio.deviceId === 'object' &&
        constraint.audio.deviceId &&
        'exact' in constraint.audio.deviceId
          ? String(constraint.audio.deviceId.exact)
          : undefined;

      const flushPttIfReady = () => {
        const buffered = pttBufferRef.current.trim();
        if (pttPendingFlushRef.current && buffered) {
          pttBufferRef.current = '';
          pttPendingFlushRef.current = false;
          void submitPromptRef.current(buffered);
        }
      };

      const sttAvailable = resolvedSttEngine.isAvailable();
      if (sttAvailable) {
        try {
          const started = await resolvedSttEngine.start({
            inputDeviceId: exactDeviceId || preferredInput,
            continuous: voiceModeRef.current === 'guidance',
            interimResults: true,
            lang: 'en-US',
            onLevel: (lvl) => setMicLevel(lvl),
            onStateChange: (_state, detail) => setSttDetail(detail ?? null),
            onInterim: (interim) => {
              setInterimTranscript(interim);
            },
            onFinal: (transcript) => {
              setInterimTranscript('');
              setLastHeardTranscript(transcript);
              if (pttActiveRef.current) {
                pttBufferRef.current = pttBufferRef.current
                  ? `${pttBufferRef.current} ${transcript}`
                  : transcript;
                return;
              }
              if (pttPendingFlushRef.current) {
                pttBufferRef.current = pttBufferRef.current
                  ? `${pttBufferRef.current} ${transcript}`
                  : transcript;
                flushPttIfReady();
                return;
              }
              if (voiceModeRef.current === 'guidance' && continuousWantedRef.current) {
                void submitPromptRef.current(transcript);
                return;
              }
              setPromptInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
            },
            onError: (msg) => {
              continuousWantedRef.current = false;
              setAudioError(msg);
              stopCaptureHardware(false);
            },
            onEnd: () => {
              sttActiveRef.current = false;
              if (micStreamHandleRef.current) {
                micStreamHandleRef.current.stop();
                micStreamHandleRef.current = null;
              }
              setIsListening(false);
              setMicLevel(0);
              setSttDetail(null);
              setInterimTranscript('');
              flushPttIfReady();
            },
          });

          if (started) {
            sttActiveRef.current = true;
            setIsListening(true);

            // Attach secondary RMS visualizer when browser SpeechRecognition owns transcription;
            // Whisper STT streams RMS levels directly via onLevel from its own AudioContext capture.
            if (
              resolvedSttEngine.id === 'browser-speech' &&
              typeof navigator !== 'undefined' &&
              typeof navigator.mediaDevices?.getUserMedia === 'function'
            ) {
              void startMicStream(preferredInput, (lvl) => setMicLevel(lvl), inputs)
                .then((handle) => {
                  if (unmountedRef.current || listenSessionEpoch !== listenEpochRef.current) {
                    handle.stop();
                    return;
                  }
                  micStreamHandleRef.current = handle;
                })
                .catch(() => {
                  // STT already running; visualizer falls back quietly if hardware meter fails
                });
            }
            return;
          }
        } catch (err: any) {
          continuousWantedRef.current = false;
          setAudioError(err?.message || 'Unable to start voice recognition.');
          stopCaptureHardware(false);
          return;
        }
      }

      try {
        const handle = await startMicStream(preferredInput, (lvl) => setMicLevel(lvl), inputs);
        if (unmountedRef.current || listenSessionEpoch !== listenEpochRef.current) {
          handle.stop();
          return;
        }
        micStreamHandleRef.current = handle;
        setIsListening(true);
      } catch (err: any) {
        continuousWantedRef.current = false;
        setAudioError(err?.message || 'Microphone access denied or hardware unavailable.');
      }
    },
    [resolvedSttEngine, stopCaptureHardware]
  );

  startListeningRef.current = startListeningSession;

  const handleToggleMic = async () => {
    setAudioError(null);
    if (isListening || continuousWantedRef.current) {
      stopCaptureHardware(false);
      return;
    }

    // Barge-in if Partner was speaking when user taps mic
    if (speechQueueRef.current?.isSpeaking()) {
      speechQueueRef.current.cancelAll();
      setIsSpeaking(false);
    }

    continuousWantedRef.current = voiceModeRef.current === 'guidance';
    await startListeningSession(false);
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (voiceModeRef.current !== 'push-to-talk' || event.repeat || pttActiveRef.current) {
        return;
      }
      if (!matchesPushToTalkShortcut(event, shortcutRef.current)) {
        return;
      }

      event.preventDefault();
      if (speechQueueRef.current?.isSpeaking()) {
        speechQueueRef.current.cancelAll();
        setIsSpeaking(false);
      }
      pttActiveRef.current = true;
      pttPendingFlushRef.current = false;
      pttBufferRef.current = '';
      continuousWantedRef.current = false;
      void startListeningRef.current(false);
    };

    const onKeyUp = (event: KeyboardEvent) => {
      if (!pttActiveRef.current) return;
      if (!matchesPushToTalkRelease(event, shortcutRef.current)) return;

      pttActiveRef.current = false;
      const buffered = pttBufferRef.current.trim();
      if (buffered) {
        pttBufferRef.current = '';
        pttPendingFlushRef.current = false;
        stopCaptureHardware(false);
        void submitPromptRef.current(buffered);
      } else {
        pttPendingFlushRef.current = true;
        stopCaptureHardware(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [stopCaptureHardware]);

  const handleOpenAudioDevices = async () => {
    const opening = !showAudioMenu;
    setShowAudioMenu(opening);
    if (opening) {
      const { inputs, outputs } = await enumerateAudioDevices();
      setAudioDevices(inputs);
      setAudioOutputs(outputs);
    }
  };

  const handleOpenContextMenu = async () => {
    const next = !showContextMenu;
    setShowContextMenu(next);
    if (next) {
      const syms = await service.queryIndexedSymbols(project.id, '').catch(() => []);
      setSymbolSuggestions(syms.slice(0, 6));
    }
  };

  const attachCurrentFile = () => {
    if (!activeFile) return;
    const label = activeFile.fileName;
    if (!attachedContexts.some((c) => c.label === label)) {
      setAttachedContexts((prev) => [
        ...prev,
        {
          contextKind: 'file',
          relativePath: activeFile.relativePath,
          startLine: 1,
          endLine: activeFile.content.split('\n').length,
          label,
        },
      ]);
    }
    setShowContextMenu(false);
  };

  const attachCurrentSelection = () => {
    if (!highlightRange) return;
    const label = `${highlightRange.relativePath.split('/').pop()}:${highlightRange.startLine}-${highlightRange.endLine}`;
    const tab = openTabs.find((t) => t.relativePath === highlightRange.relativePath);
    const snippet = tab
      ? tab.content
          .split('\n')
          .slice(highlightRange.startLine - 1, highlightRange.endLine)
          .map((l, idx) => `${highlightRange.startLine + idx}: ${l}`)
          .join('\n')
      : undefined;

    if (!attachedContexts.some((c) => c.label === label)) {
      setAttachedContexts((prev) => [
        ...prev,
        {
          contextKind: 'selection',
          relativePath: highlightRange.relativePath,
          startLine: highlightRange.startLine,
          endLine: highlightRange.endLine,
          label,
          snippet,
        },
      ]);
    }
    setShowContextMenu(false);
  };

  const attachGitDiff = async () => {
    if (!activeFile) return;
    const diff = await service.getGitDiff(project.localPath, activeFile.relativePath).catch(() => '');
    const label = `diff:${activeFile.fileName}`;
    setAttachedContexts((prev) => [
      ...prev.filter((c) => c.label !== label),
      {
        contextKind: 'diff',
        relativePath: activeFile.relativePath,
        startLine: null,
        endLine: null,
        label,
        snippet: diff || 'No uncommitted diff in active file.',
      },
    ]);
    setShowContextMenu(false);
  };

  const parseMessageActions = (actionsJson: string): WorkspaceAction[] => {
    try {
      const parsed = JSON.parse(actionsJson);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  const linkedLabel = activeSession?.linkedFile
    ? `${activeSession.linkedFile.split('/').pop()}${
        activeSession.linkedStartLine
          ? ` · lines ${activeSession.linkedStartLine}–${
              activeSession.linkedEndLine || activeSession.linkedStartLine
            }`
          : ''
      }`
    : activeFile
    ? `${activeFile.fileName}${
        highlightRange && highlightRange.relativePath === activeFile.relativePath
          ? ` · lines ${highlightRange.startLine}–${highlightRange.endLine}`
          : ''
      }`
    : null;

  return (
    <div className="flex flex-col h-full bg-app-surface text-text-primary select-none">
      {/* Header Row */}
      <div className="px-4 py-3 border-b border-app-border flex items-center justify-between shrink-0 relative">
        <span className="text-[11px] font-bold tracking-wider uppercase text-text-muted">
          AI PARTNER
        </span>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleNewChat()}
            className="px-2.5 py-1 rounded-lg bg-app-elevated hover:bg-app-elevated border border-app-border text-xs font-medium text-text-secondary hover:text-text-primary cursor-pointer"
          >
            New chat
          </button>
          <button
            type="button"
            onClick={() => setShowMoreMenu((prev) => !prev)}
            aria-label="Partner options"
            className="p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-app-elevated cursor-pointer"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>
        </div>

        {showMoreMenu && (
          <div className="absolute right-3 top-11 w-60 rounded-xl bg-app-surface border border-app-border shadow-2xl p-2 z-40 space-y-2 text-xs">
            <div>
              <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-text-muted">
                Partner Persona
              </p>
              {(['teach', 'critical', 'peer'] as PartnerMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setPartnerMode(m);
                    setShowMoreMenu(false);
                  }}
                  className={`w-full px-2.5 py-1.5 rounded-lg text-left capitalize cursor-pointer ${
                    partnerMode === m
                      ? 'bg-[#2a406c] text-white font-semibold'
                      : 'text-text-secondary hover:bg-app-elevated'
                  }`}
                >
                  {m} mode
                </button>
              ))}
            </div>

            {sessions.length > 0 && (
              <div className="border-t border-app-border pt-2">
                <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-text-muted">
                  Recent Sessions
                </p>
                <div className="max-h-28 overflow-y-auto space-y-0.5">
                  {sessions.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => void handleSelectSession(s)}
                      className="w-full px-2.5 py-1 rounded text-left truncate text-text-secondary hover:bg-app-elevated cursor-pointer"
                    >
                      {s.title}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="border-t border-app-border pt-1">
              <button
                type="button"
                onClick={() => {
                  setShowMoreMenu(false);
                  onCollapsePanel();
                }}
                className="w-full px-2.5 py-1.5 rounded-lg text-left text-text-muted hover:text-text-primary hover:bg-app-elevated cursor-pointer"
              >
                Hide AI Partner panel
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Thread Header & Linked Citation */}
      <div className="px-4 py-3 border-b border-app-border/70 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-text-primary truncate">
            {activeSession?.title || 'Codebase Walkthrough'}
          </h3>
          <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded bg-app-elevated text-[#598cf2] shrink-0">
            {partnerMode}
          </span>
        </div>
        {linkedLabel && (
          <button
            type="button"
            onClick={() => {
              const file = activeSession?.linkedFile || activeFile?.relativePath;
              const start = activeSession?.linkedStartLine || highlightRange?.startLine || 1;
              const end = activeSession?.linkedEndLine || highlightRange?.endLine || start;
              if (file) onOpenAndHighlight(file, start, end);
            }}
            className="mt-1 text-xs text-text-muted hover:text-[#598cf2] transition-colors text-left cursor-pointer"
          >
            {linkedLabel}
          </button>
        )}
      </div>

      {/* Conversation Message Stream */}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4 select-text">
        {messages.length === 0 ? (
          <div className="py-6 space-y-3 text-xs text-text-muted">
            <p className="text-text-secondary">
              Ask a question about functions, invariants, or callers in{' '}
              <span className="text-text-primary font-medium">{project.name}</span>.
            </p>
            <p>
              Partner can open files, scroll to symbols, and highlight code blocks directly while preserving human-only commit &amp; PR authorship.
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            if (msg.role === 'user') {
              return (
                <div key={msg.id} className="space-y-1.5">
                  <p className="text-[11px] font-medium text-text-muted">You</p>
                  {msg.contexts.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {msg.contexts.map((c, idx) => (
                        <span
                          key={`${c.label}-${idx}`}
                          className="text-[10px] font-mono px-2 py-0.5 rounded bg-app-editor border border-app-border text-[#598cf2]"
                        >
                          {c.label}
                        </span>
                      ))}
                    </div>
                  )}
                  <p className="text-xs sm:text-sm text-text-primary leading-relaxed whitespace-pre-wrap">
                    {msg.content}
                  </p>
                </div>
              );
            }

            const actions = parseMessageActions(msg.actionsJson);
            return (
              <div
                key={msg.id}
                className="rounded-xl bg-app-elevated border border-app-border p-3.5 space-y-2"
              >
                <p className="text-[11px] font-medium text-text-muted">Partner</p>
                <p className="text-xs sm:text-sm text-text-primary leading-relaxed whitespace-pre-wrap">
                  {msg.content}
                </p>
                {actions.length > 0 && (
                  <div className="pt-1 flex flex-wrap gap-1.5">
                    {actions.map((act, idx) => {
                      const label =
                        act.type === 'highlight_range'
                          ? `${act.path.split('/').pop()}:${act.startLine}-${act.endLine}`
                          : act.type === 'scroll_to_line'
                          ? `${act.path.split('/').pop()}:${act.line}`
                          : act.path.split('/').pop();
                      return (
                        <button
                          key={`${act.path}-${idx}`}
                          type="button"
                          onClick={() => {
                            if (act.type === 'highlight_range') {
                              onOpenAndHighlight(act.path, act.startLine, act.endLine);
                            } else if (act.type === 'scroll_to_line') {
                              onOpenAndHighlight(act.path, act.line, act.line);
                            } else {
                              onOpenAndHighlight(act.path, 1, 1);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-app-editor hover:bg-[#2a406c] hover:text-white border border-app-border text-[11px] font-mono text-accent-blue cursor-pointer"
                        >
                          <Sparkles className="w-3 h-3" />
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}

        {liveReply !== null && (
          <div
            aria-live="polite"
            className="rounded-xl bg-app-elevated border border-app-border p-3.5 space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-medium text-text-muted">Partner</p>
              {toolStatus && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-app-editor border border-app-border text-[10px] font-mono text-[#8ab4ff]">
                  <Loader2 className="w-2.5 h-2.5 animate-spin" />
                  <span>{toolStatus}</span>
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-text-primary leading-relaxed whitespace-pre-wrap">
              {liveReply || toolStatus || '…'}
            </p>
          </div>
        )}

        {chatError && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-[var(--alert-error-bg)] border border-[var(--alert-error-border)] flex items-start gap-2 text-[var(--alert-error-text)] text-xs"
          >
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-500 mt-0.5" />
            <div className="space-y-1">
              <p>{chatError}</p>
              {!llmConfig && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="text-[#8ab4ff] underline cursor-pointer"
                >
                  Open Settings
                </button>
              )}
            </div>
          </div>
        )}

        {audioError && (
          <div
            role="alert"
            className="p-2.5 rounded-xl bg-amber-950/40 border border-amber-800/60 text-amber-300 text-xs"
          >
            {audioError}
          </div>
        )}

        <div ref={feedEndRef} />
      </div>

      {/* Composer + Voice Controls Footer (Matching Screenshot 2) */}
      <div className="p-3.5 border-t border-app-border space-y-2.5 shrink-0 relative">
        {/* + Context Picker Popover */}
        {showContextMenu && (
          <div className="absolute left-3.5 right-3.5 bottom-44 rounded-xl bg-app-surface border border-app-border shadow-2xl p-2 z-40 space-y-1 text-xs">
            <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-text-muted">
              Attach Code Context
            </p>
            {activeFile && (
              <button
                type="button"
                onClick={attachCurrentFile}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-app-elevated flex items-center gap-2 text-left text-text-secondary cursor-pointer"
              >
                <FileCode2 className="w-3.5 h-3.5 text-[#598cf2]" />
                <span className="truncate">Active file: {activeFile.relativePath}</span>
              </button>
            )}
            {highlightRange && (
              <button
                type="button"
                onClick={attachCurrentSelection}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-app-elevated flex items-center gap-2 text-left text-text-secondary cursor-pointer"
              >
                <Code2 className="w-3.5 h-3.5 text-emerald-400" />
                <span>
                  Selection: lines {highlightRange.startLine}–{highlightRange.endLine}
                </span>
              </button>
            )}
            {activeFile && (
              <button
                type="button"
                onClick={() => void attachGitDiff()}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-app-elevated flex items-center gap-2 text-left text-text-secondary cursor-pointer"
              >
                <GitCompare className="w-3.5 h-3.5 text-amber-400" />
                <span>Uncommitted diff: {activeFile.fileName}</span>
              </button>
            )}
            {symbolSuggestions.length > 0 && (
              <div className="border-t border-app-border pt-1 mt-1">
                <p className="px-2 py-0.5 text-[10px] text-text-muted">Indexed symbols</p>
                {symbolSuggestions.map((sym) => (
                  <button
                    key={sym.id}
                    type="button"
                    onClick={() => {
                      const label = `sym:${sym.symbolName}`;
                      if (!attachedContexts.some((c) => c.label === label)) {
                        setAttachedContexts((prev) => [
                          ...prev,
                          {
                            contextKind: 'symbol',
                            relativePath: sym.relativePath,
                            startLine: sym.startLine,
                            endLine: sym.endLine,
                            label,
                          },
                        ]);
                      }
                      setShowContextMenu(false);
                    }}
                    className="w-full px-2.5 py-1 rounded hover:bg-app-elevated text-left font-mono text-[11px] text-text-secondary truncate cursor-pointer"
                  >
                    {sym.symbolName} ({sym.relativePath}:{sym.startLine})
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Collapsible Subagent Job Inbox */}
        {subagentJobs.length > 0 && (
          <div className="rounded-xl bg-app-editor border border-app-border px-2.5 py-2 space-y-1.5 text-[11px]">
            <button
              type="button"
              onClick={() => setShowSubagentTray((p) => !p)}
              className="w-full flex items-center justify-between text-text-secondary hover:text-text-primary cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Bot className="w-3.5 h-3.5 text-[#598cf2]" />
                <span>Background Agents ({subagentJobs.length})</span>
                {subagentJobs.some((j) => j.status === 'completed' && !j.acknowledged) && (
                  <span className="px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-400 text-[10px]">
                    {subagentJobs.filter((j) => j.status === 'completed' && !j.acknowledged).length} ready
                  </span>
                )}
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${showSubagentTray ? 'rotate-180' : ''}`}
              />
            </button>

            {showSubagentTray && (
              <div className="space-y-1.5 pt-1 border-t border-app-border">
                {subagentJobs.map((job) => (
                  <div
                    key={job.id}
                    className="rounded-lg bg-app-surface border border-app-border p-2 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] text-[#8ab4ff] truncate">
                        {job.role} · {job.status}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        {(job.status === 'queued' || job.status === 'running') && (
                          <button
                            type="button"
                            onClick={() => jobInboxRef.current.cancelJob(job.id)}
                            className="text-[10px] text-rose-400 hover:underline cursor-pointer"
                          >
                            Cancel
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label={`Dismiss ${job.id}`}
                          onClick={() => jobInboxRef.current.dismissJob(job.id)}
                          className="text-text-muted hover:text-text-primary cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    <p className="text-text-primary truncate">{job.task}</p>
                    <p className="text-text-muted line-clamp-2">{job.summary}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Attached Context Chips */}
        {attachedContexts.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {attachedContexts.map((ctx) => (
              <span
                key={ctx.label}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-app-editor border border-app-border text-[11px] font-mono text-[#8ab4ff]"
              >
                <span>{ctx.label}</span>
                <button
                  type="button"
                  onClick={() =>
                    setAttachedContexts((prev) => prev.filter((c) => c.label !== ctx.label))
                  }
                  aria-label={`Remove context ${ctx.label}`}
                  className="text-text-muted hover:text-text-primary cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}

        {/* Input Box */}
        <form
          onSubmit={(e) => void handleSend(e)}
          className="rounded-xl bg-app-editor border border-app-border p-2.5 space-y-2 focus-within:border-[#598cf2]"
        >
          <textarea
            rows={2}
            value={promptInput}
            onChange={(e) => setPromptInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSend();
              }
            }}
            placeholder="Ask about code or an issue..."
            disabled={isSending}
            className="w-full bg-transparent text-xs sm:text-sm text-text-primary placeholder-[#6b7280] resize-none focus:outline-none"
          />

          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={() => void handleOpenContextMenu()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-app-surface hover:bg-app-elevated border border-app-border text-xs font-medium text-text-secondary cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Context</span>
            </button>

            <div className="flex items-center gap-1.5">
              {isSending && (
                <button
                  type="button"
                  onClick={handleStopGeneration}
                  aria-label="Stop generation"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-950/60 hover:bg-rose-900/70 border border-rose-800/60 text-rose-200 text-xs font-medium cursor-pointer"
                >
                  <Square className="w-3 h-3 fill-current" />
                  <span>Stop</span>
                </button>
              )}
              <button
                type="submit"
                disabled={isSending || !promptInput.trim()}
                className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-[#4b7beb] hover:bg-[#3d6bd6] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {isSending ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Thinking</span>
                  </>
                ) : (
                  <>
                    <span>Send</span>
                    <ArrowUp className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            </div>
          </div>
        </form>

        {/* Live Mic Meter / Telemetry / Barge-In Row */}
        {(isListening || isSpeaking || interimTranscript || lastHeardTranscript) && (
          <div className="flex flex-col gap-1 px-2.5 py-1.5 rounded-lg bg-app-editor border border-app-border text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {isListening && (
                  <div
                    role="meter"
                    aria-label="Microphone level meter"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(micLevel * 100)}
                    className="flex items-end gap-0.5 h-3.5 shrink-0"
                  >
                    {[0.15, 0.35, 0.55, 0.75, 0.9].map((threshold, idx) => {
                      const active = micLevel >= threshold || (idx === 0 && isListening);
                      return (
                        <span
                          key={threshold}
                          className={`w-1 rounded-sm transition-all ${
                            active ? 'bg-emerald-400' : 'bg-app-border'
                          }`}
                          style={{ height: `${6 + idx * 2}px` }}
                        />
                      );
                    })}
                  </div>
                )}
                <span className="truncate text-text-secondary">
                  {interimTranscript
                    ? `“${interimTranscript}”`
                    : isSpeaking
                    ? 'Partner speaking...'
                    : sttDetail
                    ? `${sttDetail} (${Math.round(micLevel * 100)}%)`
                    : voiceMode === 'guidance'
                    ? `Listening (${Math.round(micLevel * 100)}%)`
                    : `Push-to-talk (${Math.round(micLevel * 100)}%)`}
                </span>
              </div>

              {isSpeaking && (
                <button
                  type="button"
                  onClick={handleStopSpeaking}
                  aria-label="Stop speaking"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40 hover:bg-rose-500/30 font-medium shrink-0 cursor-pointer"
                >
                  <Square className="w-2.5 h-2.5 fill-current" />
                  <span>Stop speaking</span>
                </button>
              )}
            </div>

            {lastHeardTranscript && (
              <div className="truncate text-[10px] text-[#598cf2]">
                Heard: “{lastHeardTranscript}”
              </div>
            )}
          </div>
        )}

        {/* Voice Partner Selector + Mic + Audio Settings Row */}
        <div className="flex items-center gap-2 relative">
          <div className="relative flex-1">
            <select
              aria-label="Voice Partner mode"
              value={voiceMode}
              onChange={(e) => {
                const nextMode = e.target.value as 'guidance' | 'push-to-talk' | 'text-only';
                setVoiceMode(nextMode);
                if (nextMode === 'text-only') {
                  stopCaptureHardware(false);
                  handleStopSpeaking();
                  onUpdateAudioPreferences?.({ voiceGuidanceEnabled: false });
                } else {
                  onUpdateAudioPreferences?.({ voiceGuidanceEnabled: true });
                }
              }}
              className="w-full pl-3 pr-8 py-2 rounded-xl bg-app-editor border border-app-border text-xs font-medium text-text-primary appearance-none focus:outline-none focus:border-[#598cf2] cursor-pointer"
            >
              <option value="guidance">Voice Partner · Guidance</option>
              <option value="push-to-talk">Voice Partner · Push-to-talk</option>
              <option value="text-only">Voice Partner · Text only</option>
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-text-muted absolute right-2.5 top-2.5 pointer-events-none" />
          </div>

          <button
            type="button"
            onClick={() => void handleToggleMic()}
            aria-label={isListening ? 'Stop microphone' : 'Start microphone'}
            title={isListening ? 'Stop listening' : 'Speak with microphone'}
            className={`p-2 rounded-xl border transition-colors cursor-pointer ${
              isListening
                ? 'bg-rose-950/60 border-rose-500 text-rose-400 animate-pulse'
                : 'bg-app-editor border-app-border text-text-secondary hover:text-text-primary hover:border-[#598cf2]'
            }`}
          >
            {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => void handleOpenAudioDevices()}
            aria-label="Audio settings"
            title="Audio devices & voice settings"
            className="p-2 rounded-xl bg-app-editor border border-app-border text-text-muted hover:text-text-primary cursor-pointer"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>

          {showAudioMenu && (
            <div className="absolute right-0 bottom-11 w-72 rounded-xl bg-app-surface border border-app-border shadow-2xl p-3 z-40 text-xs space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 font-semibold text-text-primary">
                  <Volume2 className="w-3.5 h-3.5 text-[#598cf2]" />
                  <span>Audio Devices</span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAudioMenu(false)}
                  aria-label="Close audio devices menu"
                  className="text-text-muted hover:text-text-primary cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="space-y-1">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                  Input Microphone
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setLocalInputDevice('System microphone');
                    onUpdateAudioPreferences?.({ audioInputDevice: 'System microphone' });
                  }}
                  className={`w-full text-left px-2 py-1 rounded truncate font-mono text-[11px] cursor-pointer ${
                    localInputDevice === 'System microphone'
                      ? 'bg-[#4b7beb]/20 text-text-primary border border-[#598cf2]/50'
                      : 'text-text-secondary hover:bg-app-elevated'
                  }`}
                >
                  System microphone (default)
                </button>
                {audioDevices.map((d, i) => {
                  const label = d.label || `Microphone ${i + 1}`;
                  const active = localInputDevice === label || localInputDevice === d.deviceId;
                  return (
                    <button
                      key={d.deviceId || `in-${i}`}
                      type="button"
                      onClick={() => {
                        setLocalInputDevice(label);
                        onUpdateAudioPreferences?.({ audioInputDevice: label });
                      }}
                      className={`w-full text-left px-2 py-1 rounded truncate font-mono text-[11px] cursor-pointer ${
                        active
                          ? 'bg-[#4b7beb]/20 text-text-primary border border-[#598cf2]/50'
                          : 'text-text-secondary hover:bg-app-elevated'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-1 pt-1 border-t border-app-border">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                  Output Speaker
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setLocalOutputDevice('System speakers');
                    onUpdateAudioPreferences?.({ audioOutputDevice: 'System speakers' });
                  }}
                  className={`w-full text-left px-2 py-1 rounded truncate font-mono text-[11px] cursor-pointer ${
                    localOutputDevice === 'System speakers'
                      ? 'bg-[#4b7beb]/20 text-text-primary border border-[#598cf2]/50'
                      : 'text-text-secondary hover:bg-app-elevated'
                  }`}
                >
                  System speakers (default)
                </button>
                {audioOutputs.map((d, i) => {
                  const label = d.label || `Speaker ${i + 1}`;
                  const active = localOutputDevice === label || localOutputDevice === d.deviceId;
                  return (
                    <button
                      key={d.deviceId || `out-${i}`}
                      type="button"
                      onClick={() => {
                        setLocalOutputDevice(label);
                        onUpdateAudioPreferences?.({ audioOutputDevice: label });
                      }}
                      className={`w-full text-left px-2 py-1 rounded truncate font-mono text-[11px] cursor-pointer ${
                        active
                          ? 'bg-[#4b7beb]/20 text-text-primary border border-[#598cf2]/50'
                          : 'text-text-secondary hover:bg-app-elevated'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Bottom Active Model & Voice Status Caption */}
        <div className="text-[11px] text-text-muted flex items-center justify-between pt-0.5">
          {llmConfig ? (
            <span className="truncate">
              {llmConfig.explanationModel || llmConfig.selectedModel} ·{' '}
              {voiceMode === 'text-only'
                ? 'Text mode'
                : voicePackReady || resolvedTtsEngine.id === 'piper-local'
                ? 'Neural Voice (Piper + Whisper)'
                : 'Voice guidance'}
            </span>
          ) : (
            <button
              type="button"
              onClick={onOpenSettings}
              className="text-[#598cf2] hover:underline cursor-pointer"
            >
              No LLM configured · Configure in Settings
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
