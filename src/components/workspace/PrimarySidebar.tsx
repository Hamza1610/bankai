import React, { useState } from 'react';
import {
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
  X,
} from 'lucide-react';
import type { ActivityTab } from '@/components/common/ActivityBar';
import type {
  ContributionProfileRecord,
  FileTreeNode,
  GitStatusEntry,
  IndexedSymbolRecord,
  ProjectRecord,
  SearchMatch,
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
            <p className="text-[10px] font-bold uppercase tracking-wider text-text-muted mb-2">
              CHANGES ({gitStatus.length})
            </p>
            {gitStatus.length === 0 ? (
              <p className="text-xs text-text-muted">Working tree clean.</p>
            ) : (
              <div className="space-y-1">
                {gitStatus.map((entry) => (
                  <button
                    key={`${entry.status}-${entry.relativePath}`}
                    type="button"
                    onClick={() => onViewFileDiff(entry.relativePath)}
                    className="w-full px-2 py-1.5 rounded bg-app-editor hover:bg-app-elevated flex items-center justify-between gap-2 text-xs text-left cursor-pointer"
                  >
                    <span className="text-text-secondary truncate font-mono">{entry.relativePath}</span>
                    <span className="text-[10px] font-bold text-amber-400 shrink-0">
                      {entry.status || 'M'}
                    </span>
                  </button>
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

      {/* EXTENSIONS / CAPABILITIES VIEW */}
      {activeTab === 'extensions' && (
        <div className="flex flex-col h-full overflow-hidden p-3 space-y-3">
          <p className="text-[11px] font-bold tracking-wider uppercase text-text-muted">
            WORKSPACE CAPABILITIES
          </p>
          <div className="space-y-2 text-xs">
            <div className="p-2.5 rounded-xl bg-app-editor border border-app-border">
              <p className="text-text-primary font-semibold">Incremental Code Indexer</p>
              <p className="text-text-muted mt-0.5">
                {project.astSymbolCount} symbols parsed in SQLite
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-app-editor border border-app-border">
              <p className="text-text-primary font-semibold">Human Authorship Guardrail</p>
              <p className="text-text-muted mt-0.5">
                Tier: {profile?.policyTier || 'standard'}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* TESTING VIEW */}
      {activeTab === 'testing' && (
        <div className="flex flex-col h-full overflow-hidden p-3 space-y-3">
          <p className="text-[11px] font-bold tracking-wider uppercase text-text-muted">
            TESTING
          </p>
          <p className="text-xs text-text-muted">
            Run project test suites directly in the active PTY shell:
          </p>
          <div className="space-y-2">
            {detectedRunners.length > 0 ? (
              detectedRunners.map((runner) => (
                <button
                  key={runner.command}
                  type="button"
                  onClick={() => onRunTerminalCommand(runner.command)}
                  className="w-full p-2.5 rounded-xl bg-app-editor hover:bg-app-elevated border border-app-border flex items-center justify-between text-xs text-left cursor-pointer"
                >
                  <span className="text-text-primary font-medium">{runner.label}</span>
                  <Play className="w-3.5 h-3.5 text-emerald-400" />
                </button>
              ))
            ) : (
              <button
                type="button"
                onClick={() => onRunTerminalCommand('echo "Run project tests here"')}
                className="w-full p-2.5 rounded-xl bg-app-editor hover:bg-app-elevated border border-app-border text-xs text-text-secondary cursor-pointer"
              >
                Open Terminal to Run Tests
              </button>
            )}
          </div>
        </div>
      )}
    </aside>
  );
};
