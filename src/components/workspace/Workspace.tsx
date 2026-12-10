import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ShieldCheck, X } from 'lucide-react';
import { TopMenuBar, TopMenuActionId } from '@/components/common/TopMenuBar';
import { ActivityBar, ActivityTab } from '@/components/common/ActivityBar';
import { StatusBar } from '@/components/common/StatusBar';
import { SplitHandle } from '@/components/common/SplitHandle';
import type { VerifiedLlmConfig } from '@/components/setup/Step3AiProvider';
import { backendApi, isTauriRuntime } from '@/features/backend/tauriApi';
import type {
  AppPreferencesRecord,
  ContributionProfileRecord,
  FileTreeNode,
  GitStatusEntry,
  IndexedSymbolRecord,
  IndexSummary,
  OpenTabRecord,
  ProjectRecord,
  SearchMatch,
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
};

export interface WorkspaceProps {
  project: ProjectRecord;
  profile: ContributionProfileRecord | null;
  initialTab?: ActivityTab;
  llmConfig: VerifiedLlmConfig | null;
  preferences?: AppPreferencesRecord;
  onUpdatePreferences?: (patch: Partial<AppPreferencesRecord>) => void;
  voicePackReady?: boolean;
  openAiPanelSeq?: number;
  onOpenProject: () => void;
  onOpenSettings: () => void;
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
    }),
    [aiPartnerService, service]
  );

  const workspaceRowRef = useRef<HTMLDivElement>(null);
  const centerColRef = useRef<HTMLDivElement>(null);

  const [sidebarWidthPx, setSidebarWidthPx] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('bankai.layout.sidebarWidthPx');
      const parsed = saved ? Number(saved) : NaN;
      return Number.isFinite(parsed) && parsed >= 120 ? parsed : 256;
    } catch {
      return 256;
    }
  });
  const [aiPanelWidthPx, setAiPanelWidthPx] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('bankai.layout.aiPanelWidthPx');
      const parsed = saved ? Number(saved) : NaN;
      return Number.isFinite(parsed) && parsed >= 150 ? parsed : 360;
    } catch {
      return 360;
    }
  });
  const [bottomPanelHeightPx, setBottomPanelHeightPx] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('bankai.layout.bottomPanelHeightPx');
      const parsed = saved ? Number(saved) : NaN;
      return Number.isFinite(parsed) && parsed >= 80 ? parsed : 208;
    } catch {
      return 208;
    }
  });

  const sidebarWidthRef = useRef(sidebarWidthPx);
  const aiPanelWidthRef = useRef(aiPanelWidthPx);
  const bottomHeightRef = useRef(bottomPanelHeightPx);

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

  // Initial load of tree, git status, persisted tabs, policy problems, and indexer
  useEffect(() => {
    setSymbolCount(project.astSymbolCount);
    const nextProblems: WorkspaceProblem[] = [];
    if (profile?.policyTier === 'strict') {
      nextProblems.push({
        id: 'policy-strict',
        severity: 'info',
        source: 'Policy',
        message:
          'Strict AI Authorship Policy active: AI Partner assists with explanation and navigation only; commits and PRs must remain 100% human-authored.',
        relativePath: profile.sourcePath || 'CONTRIBUTING.md',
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
    profile?.policyTier === 'strict'
      ? 'Strict AI policy'
      : profile?.policyTier === 'permissive'
      ? 'Permissive policy'
      : 'Standard AI policy';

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
              profile={profile}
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
                profile={profile}
                llmConfig={llmConfig}
                fileTree={fileTree}
                openTabs={openTabs}
                activeFile={activeEditorTab}
                highlightRange={highlightRange}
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
        level="New contributor"
        indexStatus={
          isIndexing
            ? 'Indexing...'
            : symbolCount > 0
            ? `${symbolCount} symbols indexed`
            : 'Index ready'
        }
      />

      <QuickOpenModal
        mode={quickOpenMode}
        fileTree={fileTree}
        onClose={() => setQuickOpenMode(null)}
        onSelectFile={(rel, line) => void handleOpenFile(rel, line)}
        onQuerySymbols={(q) => service.queryIndexedSymbols(project.id, q)}
      />

      {/* Policy Guide Modal */}
      {showPolicyModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Contribution Policy"
        >
          <div className="w-full max-w-lg bg-app-surface border border-app-border rounded-2xl p-6 shadow-2xl text-text-primary">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-amber-400" />
                <h2 className="text-lg font-bold">Contribution Policy &amp; Authorship</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowPolicyModal(false)}
                className="p-1 text-text-muted hover:text-text-primary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-sm text-text-secondary">
              <p>
                <strong>Active Policy Tier:</strong>{' '}
                <span className="text-amber-400 font-semibold">{policyLabel}</span>
              </p>
              <p className="text-text-secondary">
                Bankai enforces the Human Authorship Invariant: AI assists strictly with reading,
                architectural walkthroughs, and navigating call sites. Commit messages and PR
                descriptions remain 100% human-authored.
              </p>
              {profile?.sourcePath && (
                <p className="text-xs font-mono text-text-muted">
                  Detected from: {profile.sourcePath}
                </p>
              )}
            </div>
          </div>
        </div>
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
