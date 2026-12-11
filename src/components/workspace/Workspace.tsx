import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, X } from 'lucide-react';
import { TopMenuBar, TopMenuActionId } from '@/components/common/TopMenuBar';
import { ActivityBar, ActivityTab } from '@/components/common/ActivityBar';
import { StatusBar } from '@/components/common/StatusBar';
import { SplitHandle } from '@/components/common/SplitHandle';
import type { VerifiedLlmConfig } from '@/components/setup/Step3AiProvider';
import { backendApi, isTauriRuntime } from '@/features/backend/tauriApi';
import { clampWorkspaceDimensions } from '@/features/backend/uiScale';
import type {
  AppPreferencesRecord,
  ContributionProfileRecord,
  ContributorProgression,
  DiscoveredTestSuite,
  ExecutedTestRunResult,
  FileTreeNode,
  GitStatusEntry,
  IndexedSymbolRecord,
  IndexSummary,
  McpServerRecord,
  McpToolInfo,
  OpenTabRecord,
  PolicyValidationResult,
  ProjectRecord,
  SearchMatch,
  TestRunRecord,
  WorkspaceLayoutRecord,
} from '@/features/backend/types';
import type {
  HighlightRange,
  OpenEditorTab,
  OutputLogEntry,
  WorkspaceProblem,
} from '@/features/workspace/types';
import { PrimarySidebar } from './PrimarySidebar';
import { CodeEditor } from './CodeEditor';
import { TerminalPanel, BottomPanelTab } from './TerminalPanel';
import { QuickOpenModal, QuickOpenMode } from './QuickOpenModal';
import { AiPartnerPanel, AiPartnerService, defaultAiPartnerService } from './AiPartnerPanel';
import { CommitReviewModal } from './CommitReviewModal';
import { PolicyEditorModal } from './PolicyEditorModal';
import { TestResultsModal } from './TestResultsModal';

export interface WorkspaceService {
  readProjectTree: (localPath: string) => Promise<FileTreeNode[]>;
  readWorkspaceFile: (projectRoot: string, relativePath: string) => Promise<string>;
  writeWorkspaceFile: (projectRoot: string, relativePath: string, content: string) => Promise<void>;
  searchWorkspaceText: (projectRoot: string, query: string) => Promise<SearchMatch[]>;
  gitWorkspaceStatus: (projectRoot: string) => Promise<GitStatusEntry[]>;
  gitFileDiff: (projectRoot: string, relativePath: string) => Promise<string>;
  indexProject: (projectId: string, projectRoot: string) => Promise<IndexSummary>;
  queryIndexedSymbols: (projectId: string, query: string) => Promise<IndexedSymbolRecord[]>;
  listOpenTabs: (projectId: string) => Promise<OpenTabRecord[]>;
  upsertOpenTab: (projectId: string, relativePath: string, isActive: boolean) => Promise<OpenTabRecord[]>;
  closeOpenTab: (projectId: string, relativePath: string) => Promise<OpenTabRecord[]>;
  updateContributionProfile?: (input: {
    projectId: string;
    policyTier: 'strict' | 'standard' | 'permissive';
    allowAiCommitText: boolean;
    allowAiPrText: boolean;
    sourcePath?: string | null;
    rulesJson: string;
  }) => Promise<ContributionProfileRecord>;
  getContributorProgression?: () => Promise<ContributorProgression>;
  gitStageFiles?: (projectRoot: string, relativePaths: string[]) => Promise<void>;
  gitUnstageFiles?: (projectRoot: string, relativePaths: string[]) => Promise<void>;
  gitStagedDiff?: (projectRoot: string) => Promise<string>;
  validatePolicyText?: (
    projectId: string,
    text: string,
    target?: 'commit' | 'pr'
  ) => Promise<PolicyValidationResult>;
  gitCommitReviewed?: (
    projectId: string,
    projectRoot: string,
    message: string,
    humanAttested: boolean
  ) => Promise<string>;
  discoverTestSuites?: (projectRoot: string) => Promise<DiscoveredTestSuite[]>;
  runProjectTestSuite?: (
    projectId: string,
    projectRoot: string,
    suiteName: string,
    command: string
  ) => Promise<ExecutedTestRunResult>;
  listTestRuns?: (projectId: string) => Promise<TestRunRecord[]>;
  getWorkspaceLayout?: (projectId: string) => Promise<WorkspaceLayoutRecord | null>;
  saveWorkspaceLayout?: (layout: WorkspaceLayoutRecord) => Promise<void>;
  listMcpServers?: () => Promise<McpServerRecord[]>;
  saveMcpServer?: (input: {
    name: string;
    transport: 'stdio' | 'http';
    commandOrUrl: string;
    argsJson: string;
  }) => Promise<McpServerRecord>;
  toggleMcpServer?: (id: string, enabled: boolean) => Promise<void>;
  deleteMcpServer?: (id: string) => Promise<void>;
  listMcpTools?: (serverId: string) => Promise<McpToolInfo[]>;
  callMcpTool?: (serverName: string, toolName: string, argumentsJson: string) => Promise<string>;
}

const defaultWorkspaceService: WorkspaceService = {
  readProjectTree: (localPath) =>
    isTauriRuntime() ? backendApi.readProjectTree(localPath, 5) : Promise.resolve([]),
  readWorkspaceFile: (projectRoot, relativePath) =>
    backendApi.readWorkspaceFile(projectRoot, relativePath),
  writeWorkspaceFile: (projectRoot, relativePath, content) =>
    backendApi.writeWorkspaceFile(projectRoot, relativePath, content),
  searchWorkspaceText: (projectRoot, query) =>
    isTauriRuntime() ? backendApi.searchWorkspaceText(projectRoot, query, 100) : Promise.resolve([]),
  gitWorkspaceStatus: (projectRoot) =>
    isTauriRuntime() ? backendApi.gitWorkspaceStatus(projectRoot) : Promise.resolve([]),
  gitFileDiff: (projectRoot, relativePath) =>
    backendApi.gitFileDiff(projectRoot, relativePath),
  indexProject: (projectId, projectRoot) =>
    backendApi.indexProject(projectId, projectRoot),
  queryIndexedSymbols: (projectId, query) =>
    isTauriRuntime() ? backendApi.queryIndexedSymbols(projectId, query, 50) : Promise.resolve([]),
  listOpenTabs: (projectId) =>
    isTauriRuntime() ? backendApi.listOpenTabs(projectId) : Promise.resolve([]),
  upsertOpenTab: (projectId, relativePath, isActive) =>
    isTauriRuntime()
      ? backendApi.upsertOpenTab(projectId, relativePath, isActive)
      : Promise.resolve([]),
  closeOpenTab: (projectId, relativePath) =>
    isTauriRuntime() ? backendApi.closeOpenTab(projectId, relativePath) : Promise.resolve([]),
  updateContributionProfile: (input) =>
    isTauriRuntime()
      ? backendApi.updateContributionProfile(input)
      : Promise.resolve({
          id: `local-profile-${Date.now()}`,
          projectId: input.projectId,
          policyTier: input.policyTier,
          allowAiCommitText: input.allowAiCommitText,
          allowAiPrText: input.allowAiPrText,
          sourcePath: input.sourcePath ?? null,
          rulesJson: input.rulesJson,
          updatedAt: Date.now(),
        }),
  getContributorProgression: () =>
    isTauriRuntime()
      ? backendApi.getContributorProgression()
      : Promise.resolve({
          level: 'New contributor',
          score: 0,
          projectCount: 1,
          chatTurns: 0,
          testsPassed: 0,
          commitsReviewed: 0,
          nextLevel: 'Explorer',
          nextThreshold: 30,
        }),
  gitStageFiles: (projectRoot, relativePaths) =>
    isTauriRuntime() ? backendApi.gitStageFiles(projectRoot, relativePaths) : Promise.resolve(),
  gitUnstageFiles: (projectRoot, relativePaths) =>
    isTauriRuntime() ? backendApi.gitUnstageFiles(projectRoot, relativePaths) : Promise.resolve(),
  gitStagedDiff: (projectRoot) =>
    isTauriRuntime() ? backendApi.gitStagedDiff(projectRoot) : Promise.resolve(''),
  validatePolicyText: (projectId, text, target = 'commit') =>
    isTauriRuntime()
      ? backendApi.validatePolicyText(projectId, text, target)
      : Promise.resolve({ allowed: true, issues: [], policyTier: 'standard' }),
  gitCommitReviewed: (projectId, projectRoot, message, humanAttested) =>
    isTauriRuntime()
      ? backendApi.gitCommitReviewed(projectId, projectRoot, message, humanAttested)
      : Promise.resolve('mock-sha'),
  discoverTestSuites: (projectRoot) =>
    isTauriRuntime() ? backendApi.discoverTestSuites(projectRoot) : Promise.resolve([]),
  runProjectTestSuite: (projectId, projectRoot, suiteName, command) =>
    isTauriRuntime()
      ? backendApi.runProjectTestSuite(projectId, projectRoot, suiteName, command)
      : Promise.resolve({
          testRun: {
            id: `local-run-${Date.now()}`,
            projectId,
            suiteName,
            command,
            status: 'passed',
            passedCount: 1,
            failedCount: 0,
            durationMs: 1,
            createdAt: Date.now(),
          },
          command,
          exitCode: 0,
          rawOutput: 'Mock browser test output',
          cases: [{ name: suiteName, status: 'passed', detail: null }],
        }),
  listTestRuns: (projectId) =>
    isTauriRuntime() ? backendApi.listTestRuns(projectId) : Promise.resolve([]),
  getWorkspaceLayout: (projectId) =>
    isTauriRuntime() ? backendApi.getWorkspaceLayout(projectId) : Promise.resolve(null),
  saveWorkspaceLayout: (layout) =>
    isTauriRuntime() ? backendApi.saveWorkspaceLayout(layout) : Promise.resolve(),
  listMcpServers: () =>
    isTauriRuntime() ? backendApi.listMcpServers() : Promise.resolve([]),
  saveMcpServer: (input) =>
    isTauriRuntime()
      ? backendApi.saveMcpServer(input.name, input.transport, input.commandOrUrl, input.argsJson)
      : Promise.resolve({
          id: `mcp-${Date.now()}`,
          name: input.name,
          transport: input.transport,
          commandOrUrl: input.commandOrUrl,
          argsJson: input.argsJson,
          enabled: true,
          createdAt: Date.now(),
        }),
  toggleMcpServer: (id, enabled) =>
    isTauriRuntime() ? backendApi.toggleMcpServer(id, enabled) : Promise.resolve(),
  deleteMcpServer: (id) =>
    isTauriRuntime() ? backendApi.deleteMcpServer(id) : Promise.resolve(),
  listMcpTools: (serverId) =>
    isTauriRuntime() ? backendApi.listMcpTools(serverId) : Promise.resolve([]),
  callMcpTool: (serverName, toolName, argumentsJson) =>
    isTauriRuntime()
      ? backendApi.callMcpTool(serverName, toolName, argumentsJson)
      : Promise.resolve('MCP bridge unavailable outside Tauri runtime.'),
};

export interface WorkspaceProps {
  project: ProjectRecord;
  profile: ContributionProfileRecord | null;
  initialTab?: ActivityTab;
  llmConfig: VerifiedLlmConfig | null;
  preferences?: AppPreferencesRecord;
  onUpdatePreferences?: (patch: Partial<AppPreferencesRecord>) => void;
  onProfileUpdated?: (profile: ContributionProfileRecord) => void;
  voicePackReady?: boolean;
  openAiPanelSeq?: number;
  onOpenProject: () => void;
  onOpenSettings: (tab?: 'llm' | 'accounts' | 'voice' | 'appearance' | 'keybindings' | 'privacy') => void;
  onProjectSymbolCountChange?: (count: number) => void;
  service?: WorkspaceService;
  aiPartnerService?: AiPartnerService;
  renderAiPartnerPanel?: (ctx: {
    activeFile: OpenEditorTab | null;
    highlightRange: HighlightRange | null;
    onOpenAndHighlight: (relativePath: string, startLine: number, endLine: number) => void;
  }) => React.ReactNode;
}

export const Workspace: React.FC<WorkspaceProps> = ({
  project,
  profile,
  initialTab = 'explorer',
  llmConfig,
  preferences,
  onUpdatePreferences,
  onProfileUpdated,
  voicePackReady = false,
  openAiPanelSeq = 0,
  onOpenProject,
  onOpenSettings,
  onProjectSymbolCountChange,
  service = defaultWorkspaceService,
  aiPartnerService,
  renderAiPartnerPanel,
}) => {
  const [activeTab, setActiveTab] = useState<ActivityTab>(initialTab);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [aiPanelOpen, setAiPanelOpen] = useState(true);
  const [bottomTab, setBottomTab] = useState<BottomPanelTab>('terminal');
  const [bottomCollapsed, setBottomCollapsed] = useState(false);

  const [fileTree, setFileTree] = useState<FileTreeNode[]>([]);
  const [openTabs, setOpenTabs] = useState<OpenEditorTab[]>([]);
  const [activeFilePath, setActiveFilePath] = useState<string | null>(null);
  const [highlightRange, setHighlightRange] = useState<HighlightRange | null>(null);
  const [scrollRequest, setScrollRequest] = useState<{
    relativePath: string;
    line: number;
    seq: number;
  } | null>(null);
  const [gitStatus, setGitStatus] = useState<GitStatusEntry[]>([]);
  const [diffModal, setDiffModal] = useState<{ path: string; diff: string } | null>(null);

  const [isIndexing, setIsIndexing] = useState(false);
  const [symbolCount, setSymbolCount] = useState(project.astSymbolCount);
  const [outputLogs, setOutputLogs] = useState<OutputLogEntry[]>([]);
  const [problems, setProblems] = useState<WorkspaceProblem[]>([]);

  const [findInFileOpen, setFindInFileOpen] = useState(false);
  const [quickOpenMode, setQuickOpenMode] = useState<QuickOpenMode | null>(null);
  const [fontSizePx, setFontSizePx] = useState(preferences?.editorFontSize ?? 14);
  const [showPolicyModal, setShowPolicyModal] = useState(false);
  const [showCommitReviewModal, setShowCommitReviewModal] = useState(false);
  const [discoveredSuites, setDiscoveredSuites] = useState<DiscoveredTestSuite[]>([]);
  const [testRuns, setTestRuns] = useState<TestRunRecord[]>([]);
  const [runningSuiteId, setRunningSuiteId] = useState<string | null>(null);
  const [activeTestResult, setActiveTestResult] = useState<ExecutedTestRunResult | null>(null);
  const [inspectedHistoryRun, setInspectedHistoryRun] = useState<TestRunRecord | null>(null);
  const [mcpServers, setMcpServers] = useState<McpServerRecord[]>([]);
  const [mcpTools, setMcpTools] = useState<McpToolInfo[]>([]);
  const [currentProfile, setCurrentProfile] = useState<ContributionProfileRecord | null>(profile);
  const [progression, setProgression] = useState<ContributorProgression | null>(null);
  const [bottomMaximized, setBottomMaximized] = useState(false);
  const [editorTermCount, setEditorTermCount] = useState(1);

  const resolvedAiPartnerService = useMemo<AiPartnerService>(
    () => ({
      ...(aiPartnerService ?? defaultAiPartnerService),
      readWorkspaceFile:
        aiPartnerService?.readWorkspaceFile ??
        ((root, rel) => service.readWorkspaceFile(root, rel)),
      searchWorkspaceText:
        aiPartnerService?.searchWorkspaceText ??
        ((root, query) => service.searchWorkspaceText(root, query)),
      gitWorkspaceStatus:
        aiPartnerService?.gitWorkspaceStatus ??
        ((root) => service.gitWorkspaceStatus(root)),
      callMcpTool:
        aiPartnerService?.callMcpTool ??
        service.callMcpTool,
    }),
    [aiPartnerService, service]
  );

  const workspaceRowRef = useRef<HTMLDivElement>(null);
  const centerColRef = useRef<HTMLDivElement>(null);

  const initialViewportClamped = useMemo(() => {
    const readNum = (key: string, fallback: number, min: number) => {
      try {
        const saved = localStorage.getItem(key);
        const parsed = saved ? Number(saved) : NaN;
        return Number.isFinite(parsed) && parsed >= min ? parsed : fallback;
      } catch {
        return fallback;
      }
    };
    const w = typeof window !== 'undefined' && window.innerWidth > 0 ? window.innerWidth : 1280;
    const h = typeof window !== 'undefined' && window.innerHeight > 0 ? window.innerHeight : 720;
    return clampWorkspaceDimensions(
      {
        sidebarWidthPx: readNum('bankai.layout.sidebarWidthPx', 256, 120),
        aiPanelWidthPx: readNum('bankai.layout.aiPanelWidthPx', 360, 150),
        bottomPanelHeightPx: readNum('bankai.layout.bottomPanelHeightPx', 208, 80),
      },
      w,
      h
    );
  }, []);

  const [sidebarWidthPx, setSidebarWidthPx] = useState<number>(
    initialViewportClamped.sidebarWidthPx
  );
  const [aiPanelWidthPx, setAiPanelWidthPx] = useState<number>(
    initialViewportClamped.aiPanelWidthPx
  );
  const [bottomPanelHeightPx, setBottomPanelHeightPx] = useState<number>(
    initialViewportClamped.bottomPanelHeightPx
  );

  const sidebarWidthRef = useRef(sidebarWidthPx);
  const aiPanelWidthRef = useRef(aiPanelWidthPx);
  const bottomHeightRef = useRef(bottomPanelHeightPx);
  const layoutHydratedRef = useRef(false);

  useEffect(() => {
    sidebarWidthRef.current = sidebarWidthPx;
    aiPanelWidthRef.current = aiPanelWidthPx;
    bottomHeightRef.current = bottomPanelHeightPx;
    try {
      localStorage.setItem('bankai.layout.sidebarWidthPx', String(sidebarWidthPx));
      localStorage.setItem('bankai.layout.aiPanelWidthPx', String(aiPanelWidthPx));
      localStorage.setItem('bankai.layout.bottomPanelHeightPx', String(bottomPanelHeightPx));
    } catch {
      // Ignore storage errors in restricted environments
    }
  }, [sidebarWidthPx, aiPanelWidthPx, bottomPanelHeightPx]);

  useEffect(() => {
    let cancelled = false;
    layoutHydratedRef.current = false;
    void service
      .getWorkspaceLayout?.(project.id)
      ?.then((saved) => {
        if (cancelled) return;
        if (saved) {
          if (saved.activeSidebarTab) {
            setActiveTab(saved.activeSidebarTab as ActivityTab);
          }
          setSidebarOpen(saved.sidebarOpen);
          setAiPanelOpen(saved.aiPanelOpen);
          setBottomCollapsed(!saved.bottomPanelOpen);
          if (saved.activeBottomTab) {
            setBottomTab(saved.activeBottomTab as BottomPanelTab);
          }
          const nextDims = clampWorkspaceDimensions(
            {
              sidebarWidthPx:
                typeof saved.sidebarWidthPx === 'number' && saved.sidebarWidthPx >= 120
                  ? saved.sidebarWidthPx
                  : sidebarWidthRef.current,
              aiPanelWidthPx:
                typeof saved.aiPanelWidthPx === 'number' && saved.aiPanelWidthPx >= 150
                  ? saved.aiPanelWidthPx
                  : aiPanelWidthRef.current,
              bottomPanelHeightPx:
                typeof saved.bottomPanelHeightPx === 'number' && saved.bottomPanelHeightPx >= 80
                  ? saved.bottomPanelHeightPx
                  : bottomHeightRef.current,
            },
            typeof window !== 'undefined' && window.innerWidth > 0 ? window.innerWidth : 1280,
            typeof window !== 'undefined' && window.innerHeight > 0 ? window.innerHeight : 720
          );
          sidebarWidthRef.current = nextDims.sidebarWidthPx;
          setSidebarWidthPx(nextDims.sidebarWidthPx);
          aiPanelWidthRef.current = nextDims.aiPanelWidthPx;
          setAiPanelWidthPx(nextDims.aiPanelWidthPx);
          bottomHeightRef.current = nextDims.bottomPanelHeightPx;
          setBottomPanelHeightPx(nextDims.bottomPanelHeightPx);
        }
        layoutHydratedRef.current = true;
      })
      .catch(() => {
        layoutHydratedRef.current = true;
      });
    return () => {
      cancelled = true;
    };
  }, [project.id, service]);

  useEffect(() => {
    const handleViewportResize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      if (w <= 0 || h <= 0) return;
      const clamped = clampWorkspaceDimensions(
        {
          sidebarWidthPx: sidebarWidthRef.current,
          aiPanelWidthPx: aiPanelWidthRef.current,
          bottomPanelHeightPx: bottomHeightRef.current,
        },
        w,
        h
      );
      if (clamped.sidebarWidthPx !== sidebarWidthRef.current) {
        sidebarWidthRef.current = clamped.sidebarWidthPx;
        setSidebarWidthPx(clamped.sidebarWidthPx);
      }
      if (clamped.aiPanelWidthPx !== aiPanelWidthRef.current) {
        aiPanelWidthRef.current = clamped.aiPanelWidthPx;
        setAiPanelWidthPx(clamped.aiPanelWidthPx);
      }
      if (clamped.bottomPanelHeightPx !== bottomHeightRef.current) {
        bottomHeightRef.current = clamped.bottomPanelHeightPx;
        setBottomPanelHeightPx(clamped.bottomPanelHeightPx);
      }
    };
    window.addEventListener('resize', handleViewportResize);
    return () => window.removeEventListener('resize', handleViewportResize);
  }, []);

  useEffect(() => {
    if (!layoutHydratedRef.current || !service.saveWorkspaceLayout) return;
    const timer = setTimeout(() => {
      void service
        .saveWorkspaceLayout?.({
          projectId: project.id,
          activeSidebarTab: activeTab,
          sidebarOpen,
          aiPanelOpen,
          bottomPanelOpen: !bottomCollapsed,
          activeBottomTab: bottomTab,
          activeChatSessionId: null,
          sidebarWidthPx: Math.round(sidebarWidthPx),
          aiPanelWidthPx: Math.round(aiPanelWidthPx),
          bottomPanelHeightPx: Math.round(bottomPanelHeightPx),
          updatedAt: Date.now(),
        })
        .catch(() => {});
    }, 180);
    return () => clearTimeout(timer);
  }, [
    project.id,
    activeTab,
    sidebarOpen,
    aiPanelOpen,
    bottomCollapsed,
    bottomTab,
    sidebarWidthPx,
    aiPanelWidthPx,
    bottomPanelHeightPx,
    service,
  ]);

  const getRowWidth = () =>
    workspaceRowRef.current && workspaceRowRef.current.clientWidth > 0
      ? workspaceRowRef.current.clientWidth
      : typeof window !== 'undefined' && window.innerWidth > 0
      ? window.innerWidth
      : 1280;

  const getColHeight = () =>
    centerColRef.current && centerColRef.current.clientHeight > 0
      ? centerColRef.current.clientHeight
      : typeof window !== 'undefined' && window.innerHeight > 0
      ? window.innerHeight
      : 800;

  const handleSidebarDelta = (d: number) => {
    const maxW = Math.max(400, getRowWidth() - 88);
    const raw = sidebarWidthRef.current + d;
    if (raw < 110) {
      sidebarWidthRef.current = 256;
      setSidebarWidthPx(256);
      setSidebarOpen(false);
      return;
    }
    const next = Math.min(maxW, raw);
    sidebarWidthRef.current = next;
    setSidebarWidthPx(next);
  };

  const handleAiPanelDelta = (d: number) => {
    const maxW = Math.max(400, getRowWidth() - 88);
    const raw = aiPanelWidthRef.current - d;
    if (raw < 140) {
      aiPanelWidthRef.current = 360;
      setAiPanelWidthPx(360);
      setAiPanelOpen(false);
      return;
    }
    const next = Math.min(maxW, raw);
    aiPanelWidthRef.current = next;
    setAiPanelWidthPx(next);
  };

  const handleBottomPanelDelta = (d: number) => {
    const maxH = Math.max(320, getColHeight() - 40);
    const raw = bottomHeightRef.current - d;
    if (raw < 72) {
      bottomHeightRef.current = 208;
      setBottomPanelHeightPx(208);
      setBottomMaximized(false);
      setBottomCollapsed(true);
      return;
    }
    setBottomMaximized(false);
    const next = Math.min(maxH, raw);
    bottomHeightRef.current = next;
    setBottomPanelHeightPx(next);
  };

  useEffect(() => {
    if (preferences?.editorFontSize) {
      setFontSizePx(preferences.editorFontSize);
    }
  }, [preferences?.editorFontSize]);

  useEffect(() => {
    if (openAiPanelSeq > 0) {
      setAiPanelOpen(true);
    }
  }, [openAiPanelSeq]);
  const [pendingCommand, setPendingCommand] = useState<{ command: string; seq: number } | null>(
    null
  );
  const [clearTerminalSeq, setClearTerminalSeq] = useState(0);
  const [newTerminalSeq, setNewTerminalSeq] = useState(0);
  const [pendingContextRequest, setPendingContextRequest] = useState<{
    relativePath: string;
    startLine: number;
    endLine: number;
    seq: number;
  } | null>(null);

  const appendLog = useCallback((entry: Omit<OutputLogEntry, 'id' | 'timestamp'>) => {
    const now = new Date();
    const ts = now.toTimeString().slice(0, 8);
    setOutputLogs((prev) => [
      ...prev.slice(-199),
      {
        ...entry,
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: ts,
      },
    ]);
  }, []);

  const refreshTree = useCallback(async () => {
    try {
      const tree = await service.readProjectTree(project.localPath);
      setFileTree(tree);
    } catch (err: any) {
      appendLog({
        source: 'Editor',
        level: 'error',
        message: typeof err === 'string' ? err : err?.message || 'Failed to read file tree.',
      });
    }
  }, [project.localPath, service, appendLog]);

  const refreshGit = useCallback(async () => {
    try {
      const status = await service.gitWorkspaceStatus(project.localPath);
      setGitStatus(status);
    } catch {
      setGitStatus([]);
    }
  }, [project.localPath, service]);

  const runIndex = useCallback(async () => {
    if (!isTauriRuntime() && service === defaultWorkspaceService) return;
    setIsIndexing(true);
    try {
      const summary = await service.indexProject(project.id, project.localPath);
      setSymbolCount(summary.totalSymbols);
      onProjectSymbolCountChange?.(summary.totalSymbols);
      appendLog({
        source: 'Indexer',
        level: 'success',
        message: `Indexed ${summary.filesScanned} files (${summary.filesUpdated} updated), ${summary.totalSymbols} symbols in ${summary.durationMs}ms.`,
      });
    } catch (err: any) {
      appendLog({
        source: 'Indexer',
        level: 'error',
        message: typeof err === 'string' ? err : err?.message || 'Code indexing failed.',
      });
    } finally {
      setIsIndexing(false);
    }
  }, [project.id, project.localPath, service, appendLog, onProjectSymbolCountChange]);

  useEffect(() => {
    setCurrentProfile(profile);
  }, [profile]);

  const refreshTestingState = useCallback(async () => {
    try {
      const [suites, runs] = await Promise.all([
        service.discoverTestSuites
          ? service.discoverTestSuites(project.localPath)
          : Promise.resolve([]),
        service.listTestRuns ? service.listTestRuns(project.id) : Promise.resolve([]),
      ]);
      setDiscoveredSuites(suites);
      setTestRuns(runs);
    } catch {
      // Keep previous test state on non-fatal errors
    }
  }, [project.id, project.localPath, service]);

  useEffect(() => {
    void refreshTestingState();
  }, [refreshTestingState]);

  const refreshMcpState = useCallback(async () => {
    if (!service.listMcpServers) return;
    try {
      const servers = await service.listMcpServers();
      setMcpServers(servers);
    } catch {
      // Ignore transient MCP list failures
    }
  }, [service]);

  useEffect(() => {
    void refreshMcpState();
  }, [refreshMcpState]);

  const handleSaveMcpServer = async (input: {
    name: string;
    transport: 'stdio' | 'http';
    commandOrUrl: string;
    argsJson: string;
  }) => {
    if (!service.saveMcpServer) return;
    const saved = await service.saveMcpServer(input);
    await refreshMcpState();
    appendLog({
      source: 'MCP',
      level: 'info',
      message: `Saved MCP server "${saved.name}" (${saved.transport}).`,
    });
    if (service.listMcpTools) {
      try {
        const tools = await service.listMcpTools(saved.id);
        setMcpTools((prev) => [...prev.filter((t) => t.serverId !== saved.id), ...tools]);
      } catch {
        // Discovery can be retried via Tools button
      }
    }
  };

  const handleDiscoverMcpTools = async (serverId: string) => {
    if (!service.listMcpTools) return;
    try {
      const tools = await service.listMcpTools(serverId);
      setMcpTools((prev) => [...prev.filter((t) => t.serverId !== serverId), ...tools]);
      appendLog({
        source: 'MCP',
        level: 'success',
        message: `Discovered ${tools.length} tool(s) from MCP server.`,
      });
    } catch (err: any) {
      appendLog({
        source: 'MCP',
        level: 'error',
        message: typeof err === 'string' ? err : err?.message || 'Failed probing MCP server tools.',
      });
    }
  };

  const handleRunTestSuite = async (suite: { id: string; label: string; command: string }) => {
    if (!service.runProjectTestSuite) {
      handleRunTerminalCommand(suite.command);
      return;
    }
    setRunningSuiteId(suite.id);
    setInspectedHistoryRun(null);
    try {
      const result = await service.runProjectTestSuite(
        project.id,
        project.localPath,
        suite.label,
        suite.command
      );
      setActiveTestResult(result);
      appendLog({
        source: 'Testing',
        level: result.testRun.status === 'passed' ? 'success' : 'error',
        message: `${suite.label}: ${result.testRun.passedCount} passed, ${result.testRun.failedCount} failed.`,
      });
      await refreshTestingState();
      void service
        .getContributorProgression?.()
        ?.then((nextProg) => {
          if (nextProg) setProgression(nextProg);
        })
        .catch(() => {});
    } catch (err: any) {
      appendLog({
        source: 'Testing',
        level: 'error',
        message: typeof err === 'string' ? err : err?.message || `Failed running ${suite.label}.`,
      });
    } finally {
      setRunningSuiteId(null);
    }
  };

  useEffect(() => {
    let cancelled = false;
    void service
      .getContributorProgression?.()
      ?.then((nextProg) => {
        if (!cancelled && nextProg) setProgression(nextProg);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [project.id, service]);

  // Initial load of tree, git status, persisted tabs, policy problems, and indexer
  useEffect(() => {
    setSymbolCount(project.astSymbolCount);
    const nextProblems: WorkspaceProblem[] = [];
    if (currentProfile?.policyTier === 'strict') {
      nextProblems.push({
        id: 'policy-strict',
        severity: 'info',
        source: 'Policy',
        message:
          'Strict AI Authorship Policy active: AI Partner assists with explanation and navigation only; commits and PRs must remain 100% human-authored.',
        relativePath: currentProfile.sourcePath || 'CONTRIBUTING.md',
      });
    }
    if (!project.isGitRepo) {
      nextProblems.push({
        id: 'git-missing',
        severity: 'warning',
        source: 'Git',
        message: 'This local directory is not a Git repository.',
      });
    }
    setProblems(nextProblems);

    void (async () => {
      await Promise.all([refreshTree(), refreshGit(), runIndex()]);
      try {
        const savedTabs = await service.listOpenTabs(project.id);
        if (savedTabs.length > 0) {
          const loadedTabs: OpenEditorTab[] = [];
          let nextActive: string | null = null;
          for (const t of savedTabs) {
            try {
              const content = await service.readWorkspaceFile(project.localPath, t.relativePath);
              loadedTabs.push({
                relativePath: t.relativePath,
                fileName: t.relativePath.split('/').pop() || t.relativePath,
                content,
                savedContent: content,
                isDirty: false,
                cursorLine: t.cursorLine || 1,
              });
              if (t.isActive) {
                nextActive = t.relativePath;
              }
            } catch {
              // Ignore deleted tabs cleanly
            }
          }
          if (loadedTabs.length > 0) {
            setOpenTabs(loadedTabs);
            setActiveFilePath(nextActive || loadedTabs[0].relativePath);
          }
        }
      } catch {
        // Ignore tab restoration failure
      }
    })();
  }, [project.id]);

  const handleOpenFile = useCallback(
    async (relativePath: string, targetLine?: number, endLine?: number) => {
      if (!relativePath && targetLine && activeFilePath) {
        setScrollRequest({ relativePath: activeFilePath, line: targetLine, seq: Date.now() });
        setHighlightRange({
          relativePath: activeFilePath,
          startLine: targetLine,
          endLine: endLine || targetLine,
        });
        return;
      }

      if (!relativePath) return;

      const existing = openTabs.find((t) => t.relativePath === relativePath);
      if (existing) {
        setActiveFilePath(relativePath);
      } else {
        try {
          const content = await service.readWorkspaceFile(project.localPath, relativePath);
          const fileName = relativePath.split('/').pop() || relativePath;
          setOpenTabs((prev) => [
            ...prev,
            {
              relativePath,
              fileName,
              content,
              savedContent: content,
              isDirty: false,
              cursorLine: targetLine || 1,
            },
          ]);
          setActiveFilePath(relativePath);
        } catch (err: any) {
          appendLog({
            source: 'Editor',
            level: 'error',
            message: typeof err === 'string' ? err : err?.message || `Unable to open ${relativePath}`,
          });
          return;
        }
      }

      void service.upsertOpenTab(project.id, relativePath, true).catch(() => {});

      if (targetLine && targetLine >= 1) {
        setHighlightRange({
          relativePath,
          startLine: targetLine,
          endLine: endLine && endLine >= targetLine ? endLine : targetLine,
        });
        setScrollRequest({ relativePath, line: targetLine, seq: Date.now() });
      }
    },
    [openTabs, activeFilePath, project.id, project.localPath, service, appendLog]
  );

  const handleCloseTab = useCallback(
    (relativePath: string) => {
      setOpenTabs((prev) => {
        const next = prev.filter((t) => t.relativePath !== relativePath);
        if (activeFilePath === relativePath) {
          setActiveFilePath(next.length > 0 ? next[next.length - 1].relativePath : null);
        }
        return next;
      });
      if (!relativePath.startsWith('__bankai_terminal__:')) {
        void service.closeOpenTab(project.id, relativePath).catch(() => {});
      }
    },
    [activeFilePath, project.id, service]
  );

  const handleChangeContent = (relativePath: string, nextContent: string) => {
    setOpenTabs((prev) =>
      prev.map((t) =>
        t.relativePath === relativePath
          ? { ...t, content: nextContent, isDirty: nextContent !== t.savedContent }
          : t
      )
    );
  };

  const handleSaveFile = useCallback(
    async (relativePath: string) => {
      const target = openTabs.find((t) => t.relativePath === relativePath);
      if (!target || target.kind === 'terminal') return;
      try {
        await service.writeWorkspaceFile(project.localPath, relativePath, target.content);
        setOpenTabs((prev) =>
          prev.map((t) =>
            t.relativePath === relativePath
              ? { ...t, savedContent: target.content, isDirty: false }
              : t
          )
        );
        appendLog({
          source: 'Editor',
          level: 'success',
          message: `Saved ${relativePath}`,
        });
        void refreshGit();
        void runIndex();
      } catch (err: any) {
        appendLog({
          source: 'Editor',
          level: 'error',
          message: typeof err === 'string' ? err : err?.message || `Failed to save ${relativePath}`,
        });
      }
    },
    [openTabs, project.localPath, service, appendLog, refreshGit, runIndex]
  );

  const handleViewFileDiff = async (relativePath: string) => {
    await handleOpenFile(relativePath);
    try {
      const diff = await service.gitFileDiff(project.localPath, relativePath);
      setDiffModal({
        path: relativePath,
        diff: diff.trim() || 'No unstaged diff (untracked or staged file).',
      });
    } catch (err: any) {
      appendLog({
        source: 'Git',
        level: 'error',
        message: typeof err === 'string' ? err : err?.message || 'Failed to read diff.',
      });
    }
  };

  const handleRunTerminalCommand = (command: string) => {
    setBottomCollapsed(false);
    setBottomTab('terminal');
    setPendingCommand({ command, seq: Date.now() });
  };

  const handleMenuAction = (action: TopMenuActionId) => {
    switch (action) {
      case 'quick-open':
        setQuickOpenMode('file');
        break;
      case 'go-to-symbol':
        setQuickOpenMode('symbol');
        break;
      case 'go-to-line':
        setQuickOpenMode('line');
        break;
      case 'save-file':
        if (activeFilePath) void handleSaveFile(activeFilePath);
        break;
      case 'close-tab':
        if (activeFilePath) handleCloseTab(activeFilePath);
        break;
      case 'revert-file':
        if (activeFilePath) {
          setOpenTabs((prev) =>
            prev.map((t) =>
              t.relativePath === activeFilePath
                ? { ...t, content: t.savedContent, isDirty: false }
                : t
            )
          );
        }
        break;
      case 'find-in-file':
        setFindInFileOpen(true);
        break;
      case 'find-in-workspace':
        setSidebarOpen(true);
        setActiveTab('search');
        break;
      case 'select-all-lines':
        if (activeFilePath) {
          const tab = openTabs.find((t) => t.relativePath === activeFilePath);
          if (tab) {
            setHighlightRange({
              relativePath: activeFilePath,
              startLine: 1,
              endLine: Math.max(1, tab.content.split('\n').length),
            });
          }
        }
        break;
      case 'ask-selection':
        setAiPanelOpen(true);
        if (highlightRange) {
          setPendingContextRequest({
            ...highlightRange,
            seq: Date.now(),
          });
        }
        break;
      case 'toggle-sidebar':
        setSidebarOpen((p) => !p);
        break;
      case 'toggle-ai-panel':
        setAiPanelOpen((p) => !p);
        break;
      case 'toggle-terminal':
        setBottomCollapsed((p) => !p);
        break;
      case 'zoom-in':
        setFontSizePx((s) => Math.min(24, s + 2));
        break;
      case 'zoom-out':
        setFontSizePx((s) => Math.max(11, s - 2));
        break;
      case 'ui-zoom-in':
        void import('@/features/backend/uiScale').then((m) =>
          m.applyUiScale(m.getStoredUiScale() + 0.1)
        );
        break;
      case 'ui-zoom-out':
        void import('@/features/backend/uiScale').then((m) =>
          m.applyUiScale(m.getStoredUiScale() - 0.1)
        );
        break;
      case 'ui-zoom-reset':
        void import('@/features/backend/uiScale').then((m) => m.applyUiScale(1));
        break;
      case 'new-terminal':
        setBottomCollapsed(false);
        setBottomTab('terminal');
        setNewTerminalSeq((n) => n + 1);
        break;
      case 'new-terminal-editor': {
        const termId = `__bankai_terminal__:${Date.now()}-${editorTermCount}`;
        const label = editorTermCount === 1 ? 'Terminal' : `Terminal ${editorTermCount}`;
        setEditorTermCount((c) => c + 1);
        setOpenTabs((prev) => [
          ...prev,
          {
            relativePath: termId,
            fileName: label,
            content: '',
            savedContent: '',
            isDirty: false,
            cursorLine: 1,
            kind: 'terminal',
          },
        ]);
        setActiveFilePath(termId);
        setBottomMaximized(false);
        break;
      }
      case 'clear-terminal':
        setClearTerminalSeq((n) => n + 1);
        break;
      case 'run-reindex':
        void runIndex();
        break;
      case 'policy-guide':
      case 'about':
        setShowPolicyModal(true);
        break;
      default:
        break;
    }
  };

  // Global keyboard shortcuts (Ctrl+P, Ctrl+Shift+O, Ctrl+G, Ctrl+S, Ctrl+F, Ctrl+B)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === 'p') {
        e.preventDefault();
        setQuickOpenMode('file');
      } else if (key === 'o' && e.shiftKey) {
        e.preventDefault();
        setQuickOpenMode('symbol');
      } else if (key === 'g') {
        e.preventDefault();
        setQuickOpenMode('line');
      } else if (key === 's' && activeFilePath) {
        e.preventDefault();
        void handleSaveFile(activeFilePath);
      } else if (key === 'f' && e.shiftKey) {
        e.preventDefault();
        setSidebarOpen(true);
        setActiveTab('search');
      } else if (key === 'f') {
        e.preventDefault();
        setFindInFileOpen(true);
      } else if (key === 'b') {
        e.preventDefault();
        setSidebarOpen((p) => !p);
      } else if (key === 'v' && e.shiftKey) {
        e.preventDefault();
        setAiPanelOpen((p) => !p);
      } else if (key === ',' && !e.shiftKey) {
        e.preventDefault();
        onOpenSettings();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeFilePath, handleSaveFile, onOpenSettings]);

  const handleActivityTabClick = (tab: ActivityTab) => {
    if (tab === activeTab) {
      setSidebarOpen((prev) => !prev);
    } else {
      setActiveTab(tab);
      setSidebarOpen(true);
    }
  };

  const activeEditorTab = openTabs.find((t) => t.relativePath === activeFilePath) || null;
  const policyLabel =
    currentProfile?.policyTier === 'strict'
      ? 'Strict AI policy'
      : currentProfile?.policyTier === 'permissive'
      ? 'Permissive policy'
      : 'Standard AI policy';

  const handleSaveContributionPolicy = async (draft: ContributionProfileRecord) => {
    const saved = service.updateContributionProfile
      ? await service.updateContributionProfile({
          projectId: project.id,
          policyTier: draft.policyTier,
          allowAiCommitText: draft.allowAiCommitText,
          allowAiPrText: draft.allowAiPrText,
          sourcePath: draft.sourcePath,
          rulesJson: draft.rulesJson,
        })
      : draft;
    setCurrentProfile(saved);
    onProfileUpdated?.(saved);
    appendLog({
      source: 'Policy',
      level: 'info',
      message: `Updated contribution policy tier to "${saved.policyTier}".`,
    });
  };

  const handleStageFiles = async (paths: string[]) => {
    if (!service.gitStageFiles) return;
    await service.gitStageFiles(project.localPath, paths);
    await refreshGit();
  };

  const handleUnstageFiles = async (paths: string[]) => {
    if (!service.gitUnstageFiles) return;
    await service.gitUnstageFiles(project.localPath, paths);
    await refreshGit();
  };

  const handleCommitReviewed = async (message: string, humanAttested: boolean) => {
    const commitFn = service.gitCommitReviewed;
    if (!commitFn) {
      throw new Error('Commit service is unavailable in this environment.');
    }
    const sha = await commitFn(project.id, project.localPath, message, humanAttested);
    await refreshGit();
    void service
      .getContributorProgression?.()
      ?.then((nextProg) => {
        if (nextProg) setProgression(nextProg);
      })
      .catch(() => {});
    appendLog({
      source: 'Git',
      level: 'success',
      message: `Created human-authored commit ${sha} on ${project.activeBranch || 'HEAD'}.`,
    });
    return sha;
  };

  return (
    <div className="flex flex-col h-screen w-screen bg-app-bg text-text-primary overflow-hidden">
      <TopMenuBar
        repo={project.name}
        aiPanelOpen={aiPanelOpen}
        onMenuAction={handleMenuAction}
        onOpenProject={onOpenProject}
        onOpenSettings={onOpenSettings}
        onToggleAiPanel={() => setAiPanelOpen((p) => !p)}
      />

      <div ref={workspaceRowRef} className="flex flex-1 overflow-hidden min-h-0">
        <ActivityBar
          activeTab={activeTab}
          sidebarOpen={sidebarOpen}
          onTabChange={handleActivityTabClick}
          onOpenSettings={onOpenSettings}
        />

        {sidebarOpen && (
          <>
            <PrimarySidebar
              activeTab={activeTab}
              project={{ ...project, astSymbolCount: symbolCount }}
              profile={currentProfile}
              fileTree={fileTree}
              openTabs={openTabs}
              activeFilePath={activeFilePath}
              gitStatus={gitStatus}
              isIndexing={isIndexing}
              widthPx={sidebarWidthPx}
              onOpenFile={(rel, line) => void handleOpenFile(rel, line)}
              onCloseTab={handleCloseTab}
              onRefreshTree={() => void refreshTree()}
              onReindexProject={() => void runIndex()}
              onRefreshGitStatus={() => void refreshGit()}
              onViewFileDiff={(rel) => void handleViewFileDiff(rel)}
              onOpenCommitReview={() => setShowCommitReviewModal(true)}
              onStageFile={(rel) => void handleStageFiles([rel])}
              onUnstageFile={(rel) => void handleUnstageFiles([rel])}
              discoveredSuites={discoveredSuites}
              testRuns={testRuns}
              runningSuiteId={runningSuiteId}
              onRefreshTestSuites={() => void refreshTestingState()}
              onRunTestSuite={(suite) => void handleRunTestSuite(suite)}
              onInspectTestRun={(run) => {
                setActiveTestResult(null);
                setInspectedHistoryRun(run);
              }}
              mcpServers={mcpServers}
              mcpTools={mcpTools}
              onSaveMcpServer={handleSaveMcpServer}
              onToggleMcpServer={async (id, enabled) => {
                await service.toggleMcpServer?.(id, enabled);
                await refreshMcpState();
              }}
              onDeleteMcpServer={async (id) => {
                await service.deleteMcpServer?.(id);
                setMcpTools((prev) => prev.filter((t) => t.serverId !== id));
                await refreshMcpState();
              }}
              onDiscoverMcpTools={handleDiscoverMcpTools}
              onSearchText={(q) => service.searchWorkspaceText(project.localPath, q)}
              onSearchSymbols={(q) => service.queryIndexedSymbols(project.id, q)}
              onRunTerminalCommand={handleRunTerminalCommand}
              onOpenPolicyGuide={() => setShowPolicyModal(true)}
            />
            <SplitHandle
              orientation="vertical"
              ariaLabel="Resize Primary Sidebar"
              onDelta={handleSidebarDelta}
              onReset={() => {
                sidebarWidthRef.current = 256;
                setSidebarWidthPx(256);
              }}
            />
          </>
        )}

        {/* Center Editor + Terminal Split */}
        <div ref={centerColRef} className="flex-1 flex flex-col overflow-hidden min-w-0">
          <div className={bottomMaximized && !bottomCollapsed ? 'hidden' : 'flex-1 flex flex-col overflow-hidden min-h-0'}>
            <CodeEditor
              tabs={openTabs}
              activeFilePath={activeFilePath}
              highlightRange={highlightRange}
              scrollRequest={scrollRequest}
              fontSizePx={fontSizePx}
              projectPath={project.localPath}
              theme={preferences?.theme ?? 'dark'}
              findInFileOpen={findInFileOpen}
              onCloseFindInFile={() => setFindInFileOpen(false)}
              onSelectTab={(rel) => setActiveFilePath(rel)}
              onCloseTab={handleCloseTab}
              onChangeContent={handleChangeContent}
              onSaveFile={(rel) => void handleSaveFile(rel)}
              onSelectLineRange={(rel, start, end) =>
                setHighlightRange({ relativePath: rel, startLine: start, endLine: end })
              }
              onAskPartnerSelection={(rel, start, end) => {
                setAiPanelOpen(true);
                setPendingContextRequest({
                  relativePath: rel,
                  startLine: start,
                  endLine: end,
                  seq: Date.now(),
                });
              }}
            />
          </div>

          {!bottomCollapsed && !bottomMaximized && (
            <SplitHandle
              orientation="horizontal"
              ariaLabel="Resize Terminal Panel"
              onDelta={handleBottomPanelDelta}
              onReset={() => {
                bottomHeightRef.current = 208;
                setBottomPanelHeightPx(208);
              }}
            />
          )}

          <TerminalPanel
            projectPath={project.localPath}
            activeTab={bottomTab}
            isCollapsed={bottomCollapsed}
            outputLogs={outputLogs}
            problems={problems}
            fontSizePx={fontSizePx}
            heightPx={bottomPanelHeightPx}
            theme={preferences?.theme ?? 'dark'}
            isMaximized={bottomMaximized}
            pendingCommand={pendingCommand}
            clearSeq={clearTerminalSeq}
            newTerminalSeq={newTerminalSeq}
            onSelectTab={(tab) => {
              setBottomTab(tab);
              setBottomCollapsed(false);
            }}
            onToggleCollapse={() => {
              setBottomCollapsed((p) => !p);
              setBottomMaximized(false);
            }}
            onToggleMaximize={() => {
              setBottomCollapsed(false);
              setBottomMaximized((m) => !m);
            }}
            onLog={appendLog}
          />
        </div>

        {/* Slideable AI Partner Drawer (Collapsed handle when closed, full drawer when open) */}
        {!aiPanelOpen ? (
          <div className="w-8 bg-app-surface border-l border-app-border flex flex-col items-center py-3 shrink-0">
            <button
              type="button"
              onClick={() => setAiPanelOpen(true)}
              title="Open AI Partner Panel"
              aria-label="Open AI Partner Panel"
              className="p-1.5 rounded-lg text-[#598cf2] hover:bg-app-elevated cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <>
            <SplitHandle
              orientation="vertical"
              ariaLabel="Resize AI Partner Panel"
              onDelta={handleAiPanelDelta}
              onReset={() => {
                aiPanelWidthRef.current = 360;
                setAiPanelWidthPx(360);
              }}
            />
            <aside
              aria-label="AI Partner Panel"
              style={{ width: `${aiPanelWidthPx}px` }}
              className="bg-app-surface border-l border-app-border flex flex-col overflow-hidden shrink-0"
            >
            {renderAiPartnerPanel ? (
              renderAiPartnerPanel({
                activeFile: activeEditorTab,
                highlightRange,
                onOpenAndHighlight: (rel, start, end) => void handleOpenFile(rel, start, end),
              })
            ) : (
              <AiPartnerPanel
                project={{ ...project, astSymbolCount: symbolCount }}
                profile={currentProfile}
                llmConfig={llmConfig}
                fileTree={fileTree}
                openTabs={openTabs}
                activeFile={activeEditorTab}
                highlightRange={highlightRange}
                mcpTools={mcpTools.filter((t) =>
                  mcpServers.some((s) => s.id === t.serverId && s.enabled)
                )}
                initialPartnerMode={preferences?.partnerDefaultMode ?? 'teach'}
                audioPreferences={
                  preferences
                    ? {
                        voiceGuidanceEnabled: preferences.voiceGuidanceEnabled,
                        micOffByDefault: preferences.micOffByDefault,
                        audioInputDevice: preferences.audioInputDevice,
                        audioOutputDevice: preferences.audioOutputDevice,
                        pushToTalkShortcut: preferences.pushToTalkShortcut,
                      }
                    : undefined
                }
                onUpdateAudioPreferences={onUpdatePreferences}
                voicePackReady={voicePackReady}
                voiceGreetingSeq={openAiPanelSeq}
                pendingContextRequest={pendingContextRequest}
                onOpenAndHighlight={(rel, start, end) => void handleOpenFile(rel, start, end)}
                onOpenSettings={onOpenSettings}
                onCollapsePanel={() => setAiPanelOpen(false)}
                service={resolvedAiPartnerService}
              />
            )}
          </aside>
          </>
        )}
      </div>

      <StatusBar
        policy={policyLabel}
        branch={project.activeBranch || 'local'}
        model={llmConfig?.selectedModel || 'No model configured'}
        level={progression?.level || 'New contributor'}
        indexStatus={
          isIndexing
            ? 'Indexing...'
            : symbolCount > 0
            ? `${symbolCount} symbols indexed`
            : 'Index ready'
        }
        onClickPolicy={() => setShowPolicyModal(true)}
      />

      <QuickOpenModal
        mode={quickOpenMode}
        fileTree={fileTree}
        onClose={() => setQuickOpenMode(null)}
        onSelectFile={(rel, line) => void handleOpenFile(rel, line)}
        onQuerySymbols={(q) => service.queryIndexedSymbols(project.id, q)}
      />

      {/* Policy Editor & Tool Firewall Modal */}
      {showPolicyModal && (
        <PolicyEditorModal
          projectId={project.id}
          profile={currentProfile}
          onSave={handleSaveContributionPolicy}
          onClose={() => setShowPolicyModal(false)}
        />
      )}

      {/* Policy-Enforced SCM Commit Review Modal */}
      {showCommitReviewModal && (
        <CommitReviewModal
          projectName={project.name}
          activeBranch={project.activeBranch || 'HEAD'}
          profile={currentProfile}
          gitStatus={gitStatus}
          onStageFiles={handleStageFiles}
          onUnstageFiles={handleUnstageFiles}
          onLoadStagedDiff={() =>
            service.gitStagedDiff
              ? service.gitStagedDiff(project.localPath)
              : Promise.resolve('')
          }
          onValidateCommitText={
            service.validatePolicyText
              ? (text) => service.validatePolicyText!(project.id, text, 'commit')
              : undefined
          }
          onCommitReviewed={handleCommitReviewed}
          onClose={() => setShowCommitReviewModal(false)}
        />
      )}

      {/* Structured Test Results Modal */}
      {(activeTestResult || inspectedHistoryRun) && (
        <TestResultsModal
          result={activeTestResult}
          historyRun={inspectedHistoryRun}
          isRunning={Boolean(runningSuiteId)}
          onRerun={(suiteName, command) =>
            void handleRunTestSuite({ id: command, label: suiteName, command })
          }
          onOpenInTerminal={(command) => handleRunTerminalCommand(command)}
          onClose={() => {
            setActiveTestResult(null);
            setInspectedHistoryRun(null);
          }}
        />
      )}

      {/* Git File Diff Modal */}
      {diffModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Git Diff"
        >
          <div className="w-full max-w-2xl bg-app-surface border border-app-border rounded-2xl p-5 shadow-2xl text-text-primary max-h-[80vh] flex flex-col">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-mono font-bold text-text-primary">git diff -- {diffModal.path}</h3>
              <button
                type="button"
                onClick={() => setDiffModal(null)}
                className="p-1 text-text-muted hover:text-text-primary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <pre className="flex-1 overflow-auto p-3 rounded-xl bg-app-editor border border-app-border font-mono text-xs text-text-secondary whitespace-pre-wrap">
              {diffModal.diff}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};
