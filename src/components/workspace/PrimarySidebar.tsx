import React, { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  FileCode2,
  Folder,
  FolderOpen,
  GitBranch,
  Loader2,
  Monitor,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Terminal,
  X,
  XCircle,
} from 'lucide-react';
import type { ActivityTab } from '@/components/common/ActivityBar';
import type {
  ContributionProfileRecord,
  DiscoveredTestSuite,
  FileTreeNode,
  GitStatusEntry,
  IndexedSymbolRecord,
  McpServerRecord,
  McpToolInfo,
  ProjectRecord,
  SearchMatch,
  TestRunRecord,
} from '@/features/backend/types';
import type { OpenEditorTab } from '@/features/workspace/types';

interface PrimarySidebarProps {
  activeTab: ActivityTab;
  project: ProjectRecord;
  profile: ContributionProfileRecord | null;
  fileTree: FileTreeNode[];
  openTabs: OpenEditorTab[];
  activeFilePath: string | null;
  gitStatus: GitStatusEntry[];
  isIndexing: boolean;
  widthPx?: number;
  onOpenFile: (relativePath: string, highlightLine?: number) => void;
  onCloseTab: (relativePath: string) => void;
  onRefreshTree: () => void;
  onReindexProject: () => void;
  onRefreshGitStatus: () => void;
  onViewFileDiff: (relativePath: string) => void;
  onOpenCommitReview?: () => void;
  onStageFile?: (relativePath: string) => void;
  onUnstageFile?: (relativePath: string) => void;
  discoveredSuites?: DiscoveredTestSuite[];
  testRuns?: TestRunRecord[];
  runningSuiteId?: string | null;
  onRefreshTestSuites?: () => void;
  onRunTestSuite?: (suite: { id: string; label: string; command: string }) => void;
  onInspectTestRun?: (run: TestRunRecord) => void;
  mcpServers?: McpServerRecord[];
  mcpTools?: McpToolInfo[];
  onSaveMcpServer?: (input: {
    name: string;
    transport: 'stdio' | 'http';
    commandOrUrl: string;
    argsJson: string;
  }) => Promise<void> | void;
  onToggleMcpServer?: (id: string, enabled: boolean) => Promise<void> | void;
  onDeleteMcpServer?: (id: string) => Promise<void> | void;
  onDiscoverMcpTools?: (serverId: string) => Promise<void> | void;
  onSearchText: (query: string) => Promise<SearchMatch[]>;
  onSearchSymbols: (query: string) => Promise<IndexedSymbolRecord[]>;
  onRunTerminalCommand: (command: string) => void;
  onOpenPolicyGuide: () => void;
}

export const PrimarySidebar: React.FC<PrimarySidebarProps> = ({
  activeTab,
  project,
  profile,
  fileTree,
  openTabs,
  activeFilePath,
  gitStatus,
  isIndexing,
  widthPx = 256,
  onOpenFile,
  onCloseTab,
  onRefreshTree,
  onReindexProject,
  onRefreshGitStatus,
  onViewFileDiff,
  onOpenCommitReview,
  onStageFile,
  onUnstageFile,
  discoveredSuites = [],
  testRuns = [],
  runningSuiteId = null,
  onRefreshTestSuites,
  onRunTestSuite,
  onInspectTestRun,
  mcpServers = [],
  mcpTools = [],
  onSaveMcpServer,
  onToggleMcpServer,
  onDeleteMcpServer,
  onDiscoverMcpTools,
  onSearchText,
  onSearchSymbols,
  onRunTerminalCommand,
  onOpenPolicyGuide,
}) => {
  const [expandedDirs, setExpandedDirs] = useState<Record<string, boolean>>({ src: true });
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMatches, setSearchMatches] = useState<SearchMatch[]>([]);
  const [symbolMatches, setSymbolMatches] = useState<IndexedSymbolRecord[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  const [remoteTargetType, setRemoteTargetType] = useState('SSH targets');
  const [showSshPrompt, setShowSshPrompt] = useState(false);
  const [sshHostInput, setSshHostInput] = useState('');

  const [showAddMcp, setShowAddMcp] = useState(false);
  const [mcpName, setMcpName] = useState('');
  const [mcpTransport, setMcpTransport] = useState<'stdio' | 'http'>('http');
  const [mcpTarget, setMcpTarget] = useState('');
  const [mcpArgsText, setMcpArgsText] = useState('');

  const toggleDir = (relPath: string) => {
    setExpandedDirs((prev) => ({ ...prev, [relPath]: !prev[relPath] }));
  };

  const renderTreeNodes = (nodes: FileTreeNode[], depth: number = 0): React.ReactNode => {
    return nodes.map((node) => {
      if (node.isDir) {
        const isExpanded = Boolean(expandedDirs[node.relativePath]);
        return (
          <div key={node.relativePath}>
            <button
              type="button"
              onClick={() => toggleDir(node.relativePath)}
              style={{ paddingLeft: `${8 + depth * 12}px` }}
              className="w-full py-1 pr-2 flex items-center gap-1.5 text-left text-xs text-text-secondary hover:bg-app-elevated rounded transition-colors cursor-pointer"
            >
              {isExpanded ? (
                <ChevronDown className="w-3.5 h-3.5 text-text-muted shrink-0" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-text-muted shrink-0" />
              )}
              {isExpanded ? (
                <FolderOpen className="w-3.5 h-3.5 text-[#598cf2] shrink-0" />
              ) : (
                <Folder className="w-3.5 h-3.5 text-[#598cf2] shrink-0" />
              )}
              <span className="truncate">{node.name}</span>
            </button>
            {isExpanded && node.children.length > 0 && (
              <div>{renderTreeNodes(node.children, depth + 1)}</div>
            )}
          </div>
        );
      }

      const isActive = activeFilePath === node.relativePath;
      return (
        <button
          key={node.relativePath}
          type="button"
          onClick={() => onOpenFile(node.relativePath)}
          style={{ paddingLeft: `${22 + depth * 12}px` }}
          className={`w-full py-1 pr-2 flex items-center gap-1.5 text-left text-xs rounded transition-colors cursor-pointer ${
            isActive
              ? 'bg-[#2a406c] text-white font-medium'
              : 'text-text-secondary hover:bg-app-elevated hover:text-text-primary'
          }`}
        >
          <FileCode2 className="w-3.5 h-3.5 text-text-muted shrink-0" />
          <span className="truncate">{node.name}</span>
        </button>
      );
    });
  };

  const handleRunSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setIsSearching(true);
    try {
      const [textHits, symHits] = await Promise.all([
        onSearchText(searchQuery),
        onSearchSymbols(searchQuery),
      ]);
      setSearchMatches(textHits);
      setSymbolMatches(symHits);
    } finally {
      setIsSearching(false);
    }
  };

  // Detect probable build/test commands from root file names
  const rootNames = new Set(fileTree.map((n) => n.name));
  const detectedRunners: Array<{ label: string; command: string }> = [];
  if (rootNames.has('Cargo.toml')) {
    detectedRunners.push({ label: 'Rust Cargo Test', command: 'cargo test --lib' });
    detectedRunners.push({ label: 'Rust Cargo Check', command: 'cargo check --tests' });
  }
  if (rootNames.has('package.json')) {
    detectedRunners.push({ label: 'Frontend Vitest Suite', command: 'npm test' });
  }
  if (rootNames.has('CMakeLists.txt') || rootNames.has('Makefile')) {
    detectedRunners.push({ label: 'Build & Test (CMake/Ninja)', command: 'ctest --output-on-failure' });
  }
  if (rootNames.has('pytest.ini') || rootNames.has('pyproject.toml')) {
    detectedRunners.push({ label: 'Python Pytest Suite', command: 'pytest' });
  }

  return (
    <aside
      aria-label="Primary Sidebar"
      style={{ width: `${widthPx}px` }}
      className="bg-app-surface border-r border-app-border flex flex-col overflow-hidden shrink-0 select-none"
    >
      {/* EXPLORER VIEW */}
      {activeTab === 'explorer' && (
        <div className="flex flex-col h-full overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-app-border flex items-center justify-between">
            <span className="text-[11px] font-bold tracking-wider uppercase text-text-muted">
              EXPLORER
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onReindexProject}
                disabled={isIndexing}
                title="Re-index workspace symbols"
                aria-label="Re-index workspace symbols"
                className="p-1 rounded text-text-muted hover:text-text-primary hover:bg-app-elevated cursor-pointer"
              >
                {isIndexing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#598cf2]" />
                ) : (
                  <Cpu className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={onRefreshTree}
                title="Refresh Explorer"
                aria-label="Refresh Explorer"
                className="p-1 rounded text-text-muted hover:text-text-primary hover:bg-app-elevated cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Open Editors Section */}
          {openTabs.length > 0 && (
            <div className="border-b border-app-border px-2 py-2">
              <p className="px-2 text-[10px] font-bold tracking-wider uppercase text-text-muted mb-1">
                OPEN EDITORS
              </p>
              <div className="space-y-0.5 max-h-32 overflow-y-auto">
                {openTabs.map((tab) => (
                  <div
                    key={tab.relativePath}
                    className={`flex items-center justify-between px-2 py-1 rounded text-xs cursor-pointer group ${
                      activeFilePath === tab.relativePath
                        ? 'bg-app-elevated text-text-primary'
                        : 'text-text-secondary hover:bg-app-elevated/60 hover:text-text-primary'
                    }`}
                    onClick={() => onOpenFile(tab.relativePath)}
                  >
                    <span className="truncate">
                      {tab.isDirty ? '● ' : ''}
                      {tab.fileName}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onCloseTab(tab.relativePath);
                      }}
                      aria-label={`Close ${tab.fileName}`}
                      className="opacity-60 group-hover:opacity-100 hover:text-text-primary p-0.5 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Project File Tree */}
          <div className="flex-1 overflow-y-auto px-2 py-2">
            <div className="px-2 mb-1.5 flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-text-primary truncate">
                {project.name}
              </span>
              <span className="text-[10px] text-text-muted">
                {project.astSymbolCount} syms
              </span>
            </div>

            {fileTree.length === 0 ? (
              <p className="px-2 py-3 text-xs text-text-muted">
                No files loaded. Click Refresh to inspect workspace directory.
              </p>
            ) : (
              <div className="space-y-0.5">{renderTreeNodes(fileTree)}</div>
            )}
          </div>
        </div>
      )}

      {/* SEARCH VIEW */}
      {activeTab === 'search' && (
        <div className="flex flex-col h-full overflow-hidden p-3 space-y-3">
          <p className="text-[11px] font-bold tracking-wider uppercase text-text-muted">
            SEARCH WORKSPACE
          </p>
          <form onSubmit={handleRunSearch} className="space-y-2">
            <div className="relative flex items-center">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search code or symbols..."
                className="w-full pl-3 pr-8 py-2 rounded-lg bg-app-editor border border-app-border text-xs text-text-primary focus:outline-none focus:border-[#598cf2]"
              />
              <button
                type="submit"
                aria-label="Run workspace search"
                className="absolute right-2 text-text-muted hover:text-text-primary cursor-pointer"
              >
                {isSearching ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Search className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </form>

          <div className="flex-1 overflow-y-auto space-y-3">
            {symbolMatches.length > 0 && (
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#598cf2] mb-1">
                  INDEXED SYMBOLS ({symbolMatches.length})
                </p>
                <div className="space-y-1">
                  {symbolMatches.map((sym) => (
                    <button
                      key={sym.id}
                      type="button"
                      onClick={() => onOpenFile(sym.relativePath, sym.startLine)}
                      className="w-full p-1.5 rounded bg-app-editor hover:bg-app-elevated text-left text-xs cursor-pointer"
                    >
                      <p className="text-text-primary font-mono truncate">{sym.symbolName}</p>
                      <p className="text-[10px] text-text-muted truncate">
                        {sym.relativePath}:{sym.startLine} · {sym.kind}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-text-muted mb-1">
                TEXT MATCHES ({searchMatches.length})
              </p>
              {searchMatches.length === 0 ? (
                <p className="text-xs text-text-muted">
                  {isSearching ? 'Searching...' : 'Enter a query and press Enter.'}
                </p>
              ) : (
                <div className="space-y-1">
                  {searchMatches.map((hit, i) => (
                    <button
                      key={`${hit.relativePath}-${hit.lineNumber}-${i}`}
                      type="button"
                      onClick={() => onOpenFile(hit.relativePath, hit.lineNumber)}
                      className="w-full p-1.5 rounded bg-app-editor hover:bg-app-elevated text-left text-xs cursor-pointer"
                    >
                      <p className="text-[#598cf2] font-mono text-[11px] truncate">
                        {hit.relativePath}:{hit.lineNumber}
                      </p>
                      <p className="text-text-secondary font-mono text-[11px] truncate">
                        {hit.lineText}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SOURCE CONTROL (VCS) VIEW */}
      {activeTab === 'source-control' && (
        <div className="flex flex-col h-full overflow-hidden p-3 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold tracking-wider uppercase text-text-muted">
              SOURCE CONTROL
            </span>
            <button
              type="button"
              onClick={onRefreshGitStatus}
              title="Refresh Git Status"
              aria-label="Refresh Git Status"
              className="p-1 rounded text-text-muted hover:text-text-primary hover:bg-app-elevated cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="p-2.5 rounded-xl bg-app-editor border border-app-border text-xs space-y-1.5">
            <div className="flex items-center gap-2 text-text-primary font-medium">
              <GitBranch className="w-3.5 h-3.5 text-[#598cf2]" />
              <span>{project.isGitRepo ? project.activeBranch || 'HEAD' : 'Not a Git repo'}</span>
            </div>
            <button
              type="button"
              onClick={onOpenPolicyGuide}
              className="inline-flex items-center gap-1.5 text-[11px] text-amber-400 hover:underline cursor-pointer"
            >
              <ShieldCheck className="w-3 h-3" />
              <span>
                {profile?.policyTier === 'strict'
                  ? 'Strict AI policy: Human commits only'
                  : 'Human-authored commits enforced'}
              </span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto">
            <div className="flex items-center justify-between mb-2 gap-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-text-muted">
                CHANGES ({gitStatus.length})
              </p>
              {project.isGitRepo && onOpenCommitReview && (
                <button
                  type="button"
                  onClick={onOpenCommitReview}
                  className="px-2 py-0.5 rounded bg-[#4b7beb] hover:bg-[#3d6bd6] text-white text-[10px] font-semibold cursor-pointer"
                >
                  Review &amp; Commit
                </button>
              )}
            </div>
            {gitStatus.length === 0 ? (
              <p className="text-xs text-text-muted">Working tree clean.</p>
            ) : (
              <div className="space-y-1">
                {gitStatus.map((entry) => (
                  <div
                    key={`${entry.status}-${entry.relativePath}`}
                    className="w-full px-2 py-1.5 rounded bg-app-editor hover:bg-app-elevated flex items-center justify-between gap-1.5 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => onViewFileDiff(entry.relativePath)}
                      className="text-text-secondary hover:text-text-primary truncate font-mono text-left flex-1 cursor-pointer"
                    >
                      {entry.relativePath}
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      {onStageFile && !entry.staged && (
                        <button
                          type="button"
                          onClick={() => onStageFile(entry.relativePath)}
                          aria-label={`Stage ${entry.relativePath}`}
                          title="Stage file"
                          className="p-0.5 text-text-muted hover:text-emerald-400 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      )}
                      {onUnstageFile && entry.staged && (
                        <button
                          type="button"
                          onClick={() => onUnstageFile(entry.relativePath)}
                          aria-label={`Unstage ${entry.relativePath}`}
                          title="Unstage file"
                          className="p-0.5 text-text-muted hover:text-rose-400 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                      <span
                        className={`text-[10px] font-bold ${
                          entry.staged ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      >
                        {entry.status || 'M'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* RUN & DEBUG VIEW */}
      {activeTab === 'debug' && (
        <div className="flex flex-col h-full overflow-hidden p-3 space-y-4">
          <p className="text-[11px] font-bold tracking-wider uppercase text-text-muted">
            RUN &amp; DEBUG
          </p>
          <p className="text-xs text-text-secondary">
            Launch build or verification tasks inside the integrated PTY terminal rooted in{' '}
            <span className="font-mono text-text-primary">{project.name}</span>.
          </p>

          <div className="space-y-2">
            {detectedRunners.length === 0 ? (
              <p className="text-xs text-text-muted">
                No build manifest detected at root. Open the Terminal tab to execute custom commands.
              </p>
            ) : (
              detectedRunners.map((runner) => (
                <button
                  key={runner.command}
                  type="button"
                  onClick={() => onRunTerminalCommand(runner.command)}
                  className="w-full p-2.5 rounded-xl bg-app-editor hover:bg-app-elevated border border-app-border flex items-center justify-between text-left cursor-pointer"
                >
                  <div>
                    <p className="text-xs font-semibold text-text-primary">{runner.label}</p>
                    <p className="text-[11px] font-mono text-text-muted mt-0.5">$ {runner.command}</p>
                  </div>
                  <Play className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {/* REMOTE EXPLORER VIEW (Matches Screenshot 2) */}
      {activeTab === 'remote' && (
        <div className="flex flex-col h-full overflow-hidden p-3.5 space-y-5">
          <div>
            <p className="text-[11px] font-bold tracking-wider uppercase text-text-muted mb-3">
              REMOTE EXPLORER
            </p>
            <select
              aria-label="Remote target type"
              value={remoteTargetType}
              onChange={(e) => setRemoteTargetType(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-app-editor border border-app-border text-xs text-text-primary focus:outline-none focus:border-[#598cf2]"
            >
              <option value="SSH targets">SSH targets</option>
              <option value="Dev containers">Dev containers</option>
              <option value="WSL targets">WSL targets</option>
            </select>
          </div>

          <div className="space-y-3">
            <p className="text-[10px] font-bold tracking-wider uppercase text-text-muted">
              DEVELOPMENT ENVIRONMENTS
            </p>
            <button
              type="button"
              onClick={() => setShowSshPrompt((prev) => !prev)}
              className="w-full py-2.5 px-3 rounded-lg bg-[#4b7beb] hover:bg-[#3d6bd6] text-white text-xs font-semibold flex items-center justify-center gap-1.5 shadow cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Connect to host...</span>
            </button>

            {showSshPrompt && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (sshHostInput.trim()) {
                    onRunTerminalCommand(`ssh ${sshHostInput.trim()}`);
                    setShowSshPrompt(false);
                    setSshHostInput('');
                  }
                }}
                className="space-y-2 p-2.5 rounded-lg bg-app-editor border border-app-border"
              >
                <input
                  type="text"
                  value={sshHostInput}
                  onChange={(e) => setSshHostInput(e.target.value)}
                  placeholder="user@remote-host"
                  className="w-full px-2.5 py-1.5 rounded bg-app-surface border border-app-border text-xs font-mono text-text-primary"
                />
                <button
                  type="submit"
                  className="w-full py-1.5 rounded bg-app-elevated hover:bg-[#2a406c] text-xs text-text-primary hover:text-white cursor-pointer"
                >
                  Open SSH in Terminal
                </button>
              </form>
            )}

            <div className="space-y-1.5 pt-1">
              <p className="text-xs font-semibold text-text-primary">No remote host connected</p>
              <p className="text-xs text-text-muted leading-relaxed">
                Open the same repository in a remote environment. Your local credentials stay on this device.
              </p>
            </div>
          </div>

          <div className="pt-2">
            <p className="text-[10px] font-bold tracking-wider uppercase text-text-muted mb-2">
              RECENT
            </p>
            <button
              type="button"
              onClick={() => onRunTerminalCommand('pwd')}
              className="w-full px-3 py-2 rounded-lg bg-app-editor border border-app-border hover:border-[#598cf2] flex items-center gap-2 text-xs text-text-secondary cursor-pointer"
            >
              <Monitor className="w-3.5 h-3.5 text-[#598cf2] shrink-0" />
              <span className="truncate">localhost · Local workspace</span>
            </button>
          </div>
        </div>
      )}

      {/* EXTENSIONS & MCP BRIDGE VIEW */}
      {activeTab === 'extensions' && (
        <div className="flex flex-col h-full overflow-y-auto p-3 space-y-3">
          <p className="text-[11px] font-bold tracking-wider uppercase text-text-muted">
            WORKSPACE CAPABILITIES
          </p>
          <div className="space-y-2 text-xs">
            <div className="p-2.5 rounded-xl bg-app-editor border border-app-border">
              <p className="text-text-primary font-semibold">Code Indexer</p>
              <p className="text-text-muted mt-0.5">
                {project.astSymbolCount} symbols ready
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-app-editor border border-app-border">
              <p className="text-text-primary font-semibold">Human Authorship Guardrail</p>
              <p className="text-text-muted mt-0.5">
                Tier: {profile?.policyTier || 'standard'}
              </p>
            </div>
          </div>

          <div className="pt-2 border-t border-app-border space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold tracking-wider uppercase text-text-muted">
                MCP HOST BRIDGE ({mcpServers.length})
              </span>
              {onSaveMcpServer && (
                <button
                  type="button"
                  onClick={() => setShowAddMcp((p) => !p)}
                  aria-label="Add MCP Server"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#4b7beb] hover:bg-[#3d6bd6] text-white text-[10px] font-semibold cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>Add</span>
                </button>
              )}
            </div>

            {showAddMcp && onSaveMcpServer && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!mcpName.trim() || !mcpTarget.trim()) return;
                  const parsedArgs = mcpArgsText
                    .split(/\s+/)
                    .map((s) => s.trim())
                    .filter(Boolean);
                  await onSaveMcpServer({
                    name: mcpName.trim(),
                    transport: mcpTransport,
                    commandOrUrl: mcpTarget.trim(),
                    argsJson: JSON.stringify(parsedArgs),
                  });
                  setMcpName('');
                  setMcpTarget('');
                  setMcpArgsText('');
                  setShowAddMcp(false);
                }}
                className="p-2.5 rounded-xl bg-app-editor border border-app-border space-y-2 text-xs"
              >
                <input
                  type="text"
                  aria-label="MCP Server Name"
                  value={mcpName}
                  onChange={(e) => setMcpName(e.target.value)}
                  placeholder="Server name (e.g. github)"
                  className="w-full px-2 py-1.5 rounded bg-app-surface border border-app-border text-xs text-text-primary"
                />
                <select
                  aria-label="MCP Transport"
                  value={mcpTransport}
                  onChange={(e) => setMcpTransport(e.target.value as 'stdio' | 'http')}
                  className="w-full px-2 py-1.5 rounded bg-app-surface border border-app-border text-xs text-text-primary"
                >
                  <option value="http">HTTP JSON-RPC</option>
                  <option value="stdio">stdio Child Process</option>
                </select>
                <input
                  type="text"
                  aria-label="MCP Command or URL"
                  value={mcpTarget}
                  onChange={(e) => setMcpTarget(e.target.value)}
                  placeholder={mcpTransport === 'http' ? 'http://localhost:8080/mcp' : 'npx'}
                  className="w-full px-2 py-1.5 rounded bg-app-surface border border-app-border text-xs font-mono text-text-primary"
                />
                {mcpTransport === 'stdio' && (
                  <input
                    type="text"
                    aria-label="MCP stdio Arguments"
                    value={mcpArgsText}
                    onChange={(e) => setMcpArgsText(e.target.value)}
                    placeholder="-y @modelcontextprotocol/server-github"
                    className="w-full px-2 py-1.5 rounded bg-app-surface border border-app-border text-xs font-mono text-text-primary"
                  />
                )}
                <button
                  type="submit"
                  className="w-full py-1.5 rounded bg-[#4b7beb] hover:bg-[#3d6bd6] text-white text-xs font-semibold cursor-pointer"
                >
                  Save MCP Server
                </button>
              </form>
            )}

            {mcpServers.length === 0 ? (
              <p className="text-xs text-text-muted">
                No external MCP servers connected. Tools run gated by your Policy Tier.
              </p>
            ) : (
              <div className="space-y-1.5">
                {mcpServers.map((srv) => {
                  const srvTools = mcpTools.filter((t) => t.serverId === srv.id);
                  return (
                    <div
                      key={srv.id}
                      className="p-2.5 rounded-xl bg-app-editor border border-app-border space-y-1.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <label className="flex items-center gap-1.5 min-w-0 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={srv.enabled}
                            onChange={(e) => void onToggleMcpServer?.(srv.id, e.target.checked)}
                            aria-label={`Enable MCP ${srv.name}`}
                            className="accent-[#4b7beb]"
                          />
                          <span className="font-semibold text-text-primary truncate">{srv.name}</span>
                        </label>
                        <div className="flex items-center gap-1 shrink-0">
                          {onDiscoverMcpTools && (
                            <button
                              type="button"
                              onClick={() => void onDiscoverMcpTools(srv.id)}
                              className="px-1.5 py-0.5 rounded bg-app-surface hover:bg-app-elevated border border-app-border text-[10px] text-[#598cf2] cursor-pointer"
                            >
                              Tools
                            </button>
                          )}
                          {onDeleteMcpServer && (
                            <button
                              type="button"
                              onClick={() => void onDeleteMcpServer(srv.id)}
                              aria-label={`Delete MCP ${srv.name}`}
                              className="p-0.5 text-text-muted hover:text-rose-400 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                      <p className="text-[10px] font-mono text-text-muted truncate">
                        {srv.transport}: {srv.commandOrUrl}
                      </p>
                      {srvTools.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {srvTools.map((tool) => (
                            <span
                              key={`${srv.id}-${tool.name}`}
                              className="px-1.5 py-0.5 rounded bg-app-surface border border-app-border text-[10px] font-mono text-emerald-400"
                            >
                              {tool.name}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TESTING VIEW */}
      {activeTab === 'testing' && (
        <div className="flex flex-col h-full overflow-hidden p-3 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold tracking-wider uppercase text-text-muted">
              TESTING
            </span>
            {onRefreshTestSuites && (
              <button
                type="button"
                onClick={onRefreshTestSuites}
                title="Refresh Test Suites"
                aria-label="Refresh Test Suites"
                className="p-1 rounded text-text-muted hover:text-text-primary hover:bg-app-elevated cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto space-y-3">
            {/* Discovered & Manifest Test Suites */}
            <div className="space-y-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-text-muted">
                TEST SUITES ({discoveredSuites.length || detectedRunners.length})
              </p>
              {(discoveredSuites.length > 0
                ? discoveredSuites
                : detectedRunners.map((r) => ({
                    id: r.command,
                    label: r.label,
                    command: r.command,
                    framework: 'shell',
                    cases: [] as string[],
                  }))
              ).map((suite) => {
                const isRunning = runningSuiteId === suite.id;
                return (
                  <div
                    key={suite.id}
                    className="p-2.5 rounded-xl bg-app-editor border border-app-border space-y-2 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-text-primary font-semibold truncate">{suite.label}</p>
                        <p className="text-[11px] font-mono text-text-muted truncate mt-0.5">
                          $ {suite.command}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={Boolean(runningSuiteId)}
                          onClick={() =>
                            onRunTestSuite
                              ? onRunTestSuite(suite)
                              : onRunTerminalCommand(suite.command)
                          }
                          aria-label={`Run ${suite.label}`}
                          title="Run Suite & View Results"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#4b7beb] hover:bg-[#3d6bd6] text-white text-[10px] font-semibold cursor-pointer disabled:opacity-50"
                        >
                          {isRunning ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Play className="w-3 h-3" />
                          )}
                          <span>{isRunning ? 'Running' : 'Run'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onRunTerminalCommand(suite.command)}
                          aria-label={`Open ${suite.label} in terminal`}
                          title="Run inside Terminal"
                          className="p-1 rounded bg-app-surface hover:bg-app-elevated border border-app-border text-text-muted hover:text-text-primary cursor-pointer"
                        >
                          <Terminal className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    {suite.cases.length > 0 && (
                      <div className="pl-2 border-l border-app-border space-y-0.5">
                        {suite.cases.slice(0, 6).map((fileRel) => (
                          <button
                            key={fileRel}
                            type="button"
                            onClick={() => onOpenFile(fileRel)}
                            className="block w-full text-left text-[11px] font-mono text-text-secondary hover:text-[#598cf2] truncate cursor-pointer"
                          >
                            {fileRel}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}

              {discoveredSuites.length === 0 && detectedRunners.length === 0 && (
                <button
                  type="button"
                  onClick={() => onRunTerminalCommand('echo "Run project tests here"')}
                  className="w-full p-2.5 rounded-xl bg-app-editor hover:bg-app-elevated border border-app-border text-xs text-text-secondary cursor-pointer"
                >
                  Open Terminal to Run Tests
                </button>
              )}
            </div>

            {/* Recorded Test Runs History */}
            <div className="space-y-1.5 pt-2 border-t border-app-border">
              <p className="text-[10px] font-bold uppercase tracking-wider text-text-muted">
                RECENT RUNS ({testRuns.length})
              </p>
              {testRuns.length === 0 ? (
                <p className="text-xs text-text-muted">No recorded test runs yet.</p>
              ) : (
                <div className="space-y-1">
                  {testRuns.slice(0, 10).map((run) => (
                    <button
                      key={run.id}
                      type="button"
                      onClick={() => onInspectTestRun?.(run)}
                      className="w-full p-2 rounded-lg bg-app-editor hover:bg-app-elevated border border-app-border flex items-center justify-between gap-2 text-xs text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        {run.status === 'passed' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                        )}
                        <span className="truncate text-text-primary font-medium">
                          {run.suiteName}
                        </span>
                      </div>
                      <span className="text-[10px] font-mono text-text-muted shrink-0">
                        {run.passedCount}/{run.passedCount + run.failedCount}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </aside>
  );
};
