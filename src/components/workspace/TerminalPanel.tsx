import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Maximize2,
  Minimize2,
  Plus,
  Terminal as TerminalIcon,
  Trash2,
} from 'lucide-react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { backendApi, isTauriRuntime } from '@/features/backend/tauriApi';
import type { OutputLogEntry, WorkspaceProblem } from '@/features/workspace/types';

export type BottomPanelTab = 'terminal' | 'problems' | 'output';

interface TerminalTabItem {
  id: string;
  label: string;
  sessionId: string | null;
  shell: string;
}

interface TerminalPanelProps {
  projectPath: string;
  activeTab: BottomPanelTab;
  isCollapsed: boolean;
  outputLogs: OutputLogEntry[];
  problems: WorkspaceProblem[];
  fontSizePx?: number;
  heightPx?: number;
  theme?: 'dark' | 'light';
  isMaximized?: boolean;
  pendingCommand?: { command: string; seq: number } | null;
  clearSeq?: number;
  newTerminalSeq?: number;
  onSelectTab: (tab: BottomPanelTab) => void;
  onToggleCollapse: () => void;
  onToggleMaximize?: () => void;
  onLog: (entry: Omit<OutputLogEntry, 'id' | 'timestamp'>) => void;
}

export const TerminalPanel: React.FC<TerminalPanelProps> = ({
  projectPath,
  activeTab,
  isCollapsed,
  outputLogs,
  problems,
  fontSizePx = 13,
  heightPx = 208,
  theme = 'dark',
  isMaximized = false,
  pendingCommand,
  clearSeq = 0,
  newTerminalSeq = 0,
  onSelectTab,
  onToggleCollapse,
  onToggleMaximize,
  onLog,
}) => {
  const [terminals, setTerminals] = useState<TerminalTabItem[]>([
    { id: 'term-1', label: 'host bash', sessionId: null, shell: 'host bash' },
  ]);
  const [activeTermId, setActiveTermId] = useState('term-1');
  const [manualInput, setManualInput] = useState('');
  const [fallbackLines, setFallbackLines] = useState<string[]>([]);

  const hostRef = useRef<HTMLDivElement>(null);
  const xtermMap = useRef<Record<string, { term: Terminal; fit: FitAddon; sessionId: string | null }>>({});
  const unlistenMap = useRef<Record<string, Array<() => void>>>({});

  const activeTerm = terminals.find((t) => t.id === activeTermId) || terminals[0];

  const spawnPtyForTab = async (tabId: string) => {
    const container = hostRef.current;
    if (!container || !isTauriRuntime()) return;

    // Avoid recreating existing live xterm instance for the same tab
    if (xtermMap.current[tabId]?.sessionId) {
      return;
    }

    let term: Terminal;
    let fit: FitAddon;
    try {
      term = new Terminal({
        theme:
          theme === 'light'
            ? { background: '#f9fafc', foreground: '#111827', cursor: '#3b82f6' }
            : { background: '#14171f', foreground: '#e5e7eb', cursor: '#598cf2' },
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
        fontSize: fontSizePx,
        cursorBlink: true,
      });
      fit = new FitAddon();
      term.loadAddon(fit);
      container.innerHTML = '';
      term.open(container);
      fit.fit();
    } catch {
      return;
    }

    try {
      const info = await backendApi.ptySpawn(projectPath, term.cols || 80, term.rows || 18);
      xtermMap.current[tabId] = { term, fit, sessionId: info.sessionId };

      setTerminals((prev) =>
        prev.map((t) =>
          t.id === tabId
            ? {
                ...t,
                sessionId: info.sessionId,
                shell: info.shell,
                label: info.shell.split(/[\\/]/).pop() || 'shell',
              }
            : t
        )
      );

      const unlistenData = await backendApi.onPtyData(info.sessionId, (chunk) => {
        term.write(chunk);
      });
      const unlistenExit = await backendApi.onPtyExit(info.sessionId, () => {
        term.writeln('\r\n[process exited]');
      });
      const dataDisposable = term.onData((data) => {
        void backendApi.ptyWrite(info.sessionId, data);
      });

      unlistenMap.current[tabId] = [
        unlistenData,
        unlistenExit,
        () => dataDisposable.dispose(),
      ];

      onLog({
        source: 'Terminal',
        level: 'info',
        message: `Spawned ${info.shell} in ${projectPath}`,
      });
    } catch (err: any) {
      const msg = typeof err === 'string' ? err : err?.message || 'Failed to spawn PTY session.';
      term.writeln(`\r\n[PTY error] ${msg}`);
      onLog({ source: 'Terminal', level: 'error', message: msg });
    }
  };

  useEffect(() => {
    if (!isCollapsed && activeTab === 'terminal' && isTauriRuntime()) {
      void spawnPtyForTab(activeTermId);
    }
  }, [activeTab, activeTermId, isCollapsed, projectPath]);

  // Resize observer to keep PTY rows/cols synced
  useEffect(() => {
    const el = hostRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(() => {
      const entry = xtermMap.current[activeTermId];
      if (entry) {
        try {
          entry.fit.fit();
          if (entry.sessionId) {
            void backendApi.ptyResize(
              entry.sessionId,
              entry.term.cols || 80,
              entry.term.rows || 18
            );
          }
        } catch {
          // Ignore layout race during collapse
        }
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [activeTermId]);

  // Live font-size synchronization for mounted xterm instances
  useEffect(() => {
    Object.values(xtermMap.current).forEach((entry) => {
      try {
        entry.term.options.fontSize = fontSizePx;
        entry.fit.fit();
        if (entry.sessionId && isTauriRuntime()) {
          void backendApi.ptyResize(
            entry.sessionId,
            entry.term.cols || 80,
            entry.term.rows || 18
          );
        }
      } catch {
        // Ignore resize race while hidden
      }
    });
  }, [fontSizePx]);

  // Live theme synchronization for mounted xterm instances
  useEffect(() => {
    const nextTheme =
      theme === 'light'
        ? { background: '#f9fafc', foreground: '#111827', cursor: '#3b82f6' }
        : { background: '#14171f', foreground: '#e5e7eb', cursor: '#598cf2' };
    Object.values(xtermMap.current).forEach((entry) => {
      try {
        entry.term.options.theme = nextTheme;
      } catch {
        // Ignore
      }
    });
  }, [theme]);

  // Cleanup all PTY sessions on unmount
  useEffect(() => {
    return () => {
      Object.values(unlistenMap.current).forEach((list) => list.forEach((fn) => fn()));
      Object.values(xtermMap.current).forEach((item) => {
        if (item.sessionId && isTauriRuntime()) {
          void backendApi.ptyKill(item.sessionId);
        }
        item.term.dispose();
      });
    };
  }, []);

  // Handle commands dispatched from Run & Debug / Remote / Testing
  useEffect(() => {
    if (!pendingCommand) return;
    const entry = xtermMap.current[activeTermId];
    if (entry?.sessionId && isTauriRuntime()) {
      void backendApi.ptyWrite(entry.sessionId, `${pendingCommand.command}\r`);
    } else {
      setFallbackLines((prev) => [
        ...prev,
        `$ ${pendingCommand.command}`,
        ...(isTauriRuntime()
          ? ['[Spawning terminal session...]']
          : ['[Desktop PTY terminal available when running via npm run tauri dev]']),
      ]);
    }
  }, [pendingCommand, activeTermId]);

  // Clear active terminal
  useEffect(() => {
    if (clearSeq === 0) return;
    const entry = xtermMap.current[activeTermId];
    entry?.term.clear();
    setFallbackLines([]);
  }, [clearSeq, activeTermId]);

  // Create new terminal tab from top menu
  useEffect(() => {
    if (newTerminalSeq === 0) return;
    const nextId = `term-${Date.now()}`;
    setTerminals((prev) => [
      ...prev,
      { id: nextId, label: `shell ${prev.length + 1}`, sessionId: null, shell: 'host bash' },
    ]);
    setActiveTermId(nextId);
  }, [newTerminalSeq]);

  const handleAddTerminal = () => {
    const nextId = `term-${Date.now()}`;
    setTerminals((prev) => [
      ...prev,
      { id: nextId, label: `shell ${prev.length + 1}`, sessionId: null, shell: 'host bash' },
    ]);
    setActiveTermId(nextId);
    onSelectTab('terminal');
  };

  const handleKillActiveTerminal = () => {
    const entry = xtermMap.current[activeTermId];
    if (entry?.sessionId && isTauriRuntime()) {
      void backendApi.ptyKill(entry.sessionId);
    }
    unlistenMap.current[activeTermId]?.forEach((fn) => fn());
    delete unlistenMap.current[activeTermId];
    entry?.term.dispose();
    delete xtermMap.current[activeTermId];

    if (terminals.length <= 1) {
      const freshId = `term-${Date.now()}`;
      setTerminals([{ id: freshId, label: 'host bash', sessionId: null, shell: 'host bash' }]);
      setActiveTermId(freshId);
      setFallbackLines([]);
      return;
    }

    const remaining = terminals.filter((t) => t.id !== activeTermId);
    setTerminals(remaining);
    setActiveTermId(remaining[0].id);
  };

  const platformLabel =
    typeof navigator !== 'undefined' && navigator.userAgent.toLowerCase().includes('win')
      ? 'windows'
      : 'linux';

  return (
    <div
      style={!isCollapsed && !isMaximized ? { height: `${heightPx}px` } : undefined}
      className={`bg-app-surface border-t border-app-border flex flex-col shrink-0 ${
        isCollapsed ? 'h-9' : isMaximized ? 'flex-1 min-h-0' : ''
      }`}
    >
      {/* Header Bar (Matching Screenshot 2) */}
      <div className="h-9 px-4 bg-app-elevated border-b border-app-border flex items-center justify-between text-[12px] shrink-0 select-none">
        <div className="flex items-center gap-6">
          <button
            type="button"
            onClick={() => onSelectTab('terminal')}
            className={`h-9 border-b-2 transition-colors cursor-pointer ${
              activeTab === 'terminal'
                ? 'border-[#598cf2] text-text-primary font-semibold'
                : 'border-transparent text-text-muted hover:text-text-primary'
            }`}
          >
            TERMINAL
          </button>
          <button
            type="button"
            onClick={() => onSelectTab('problems')}
            className={`h-9 border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'problems'
                ? 'border-[#598cf2] text-text-primary font-semibold'
                : 'border-transparent text-text-muted hover:text-text-primary'
            }`}
          >
            <span>PROBLEMS</span>
            {problems.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-app-elevated text-[10px] text-amber-400">
                {problems.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => onSelectTab('output')}
            className={`h-9 border-b-2 transition-colors cursor-pointer ${
              activeTab === 'output'
                ? 'border-[#598cf2] text-text-primary font-semibold'
                : 'border-transparent text-text-muted hover:text-text-primary'
            }`}
          >
            OUTPUT
          </button>
        </div>

        <div className="flex items-center gap-3 text-xs text-text-muted">
          {terminals.length > 1 && activeTab === 'terminal' && (
            <div className="flex items-center gap-1">
              {terminals.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTermId(t.id)}
                  className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                    t.id === activeTermId
                      ? 'bg-[#2a406c] text-white'
                      : 'bg-app-editor text-text-muted hover:text-text-primary'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          )}

          <span className="hidden sm:inline font-mono text-text-secondary">
            {activeTerm?.label || 'host bash'}
          </span>
          <span className="hidden md:inline text-text-muted">{platformLabel}</span>

          <button
            type="button"
            onClick={handleAddTerminal}
            title="New Terminal"
            aria-label="New Terminal"
            className="p-1 rounded hover:bg-app-elevated hover:text-text-primary cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleKillActiveTerminal}
            title="Kill Terminal"
            aria-label="Kill Terminal"
            className="p-1 rounded hover:bg-app-elevated hover:text-rose-400 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          {onToggleMaximize && (
            <button
              type="button"
              onClick={onToggleMaximize}
              title={isMaximized ? 'Restore panel size' : 'Maximize panel height'}
              aria-label={isMaximized ? 'Restore panel size' : 'Maximize panel height'}
              className="p-1 rounded hover:bg-app-elevated hover:text-text-primary cursor-pointer"
            >
              {isMaximized ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={onToggleCollapse}
            title={isCollapsed ? 'Expand bottom panel' : 'Collapse bottom panel'}
            aria-label={isCollapsed ? 'Expand bottom panel' : 'Collapse bottom panel'}
            className="p-1 rounded hover:bg-app-elevated hover:text-text-primary cursor-pointer"
          >
            {isCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Viewport */}
      {!isCollapsed && (
        <div className="flex-1 bg-app-editor overflow-hidden flex flex-col">
          {activeTab === 'terminal' && (
            isTauriRuntime() ? (
              <div ref={hostRef} className="w-full h-full p-2" />
            ) : (
              <div
                style={{ fontSize: `${fontSizePx}px` }}
                className="flex-1 p-3 font-mono text-text-secondary flex flex-col justify-between overflow-auto"
              >
                <div className="space-y-1">
                  <p className="text-text-muted">
                    <TerminalIcon className="w-3.5 h-3.5 inline mr-1.5 text-[#598cf2]" />
                    PTY terminal ready at <span className="text-text-primary">{projectPath}</span> (live host shell spawns inside Tauri runtime)
                  </p>
                  {fallbackLines.map((line, i) => (
                    <p
                      key={i}
                      className={line.startsWith('$') ? 'text-emerald-400' : 'text-text-secondary'}
                    >
                      {line}
                    </p>
                  ))}
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!manualInput.trim()) return;
                    setFallbackLines((prev) => [
                      ...prev,
                      `$ ${manualInput.trim()}`,
                      '[Desktop PTY shell executes inside npm run tauri dev]',
                    ]);
                    setManualInput('');
                  }}
                  className="flex items-center gap-2 pt-2 border-t border-app-border"
                >
                  <span className="text-emerald-400">$</span>
                  <input
                    type="text"
                    value={manualInput}
                    onChange={(e) => setManualInput(e.target.value)}
                    placeholder="Type command..."
                    className="flex-1 bg-transparent text-text-primary focus:outline-none"
                  />
                </form>
              </div>
            )
          )}

          {activeTab === 'problems' && (
            <div className="flex-1 overflow-y-auto p-3 space-y-2 text-xs">
              {problems.length === 0 ? (
                <p className="text-text-muted">No workspace problems or policy violations detected.</p>
              ) : (
                problems.map((prob) => (
                  <div
                    key={prob.id}
                    className="px-3 py-2 rounded-lg bg-app-surface border border-app-border flex items-start gap-2.5"
                  >
                    <AlertTriangle
                      className={`w-4 h-4 shrink-0 mt-0.5 ${
                        prob.severity === 'error'
                          ? 'text-rose-400'
                          : prob.severity === 'warning'
                          ? 'text-amber-400'
                          : 'text-[#598cf2]'
                      }`}
                    />
                    <div>
                      <p className="text-text-primary">{prob.message}</p>
                      <p className="text-text-muted text-[11px] mt-0.5">
                        [{prob.source}] {prob.relativePath || ''}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === 'output' && (
            <div className="flex-1 overflow-y-auto p-3 space-y-1 font-mono text-xs">
              {outputLogs.length === 0 ? (
                <p className="text-text-muted">No workspace output recorded yet.</p>
              ) : (
                outputLogs.map((log) => (
                  <div key={log.id} className="flex items-start gap-2">
                    <span className="text-text-muted shrink-0">[{log.timestamp}]</span>
                    <span className="text-[#598cf2] shrink-0">[{log.source}]</span>
                    <span
                      className={
                        log.level === 'error'
                          ? 'text-rose-400'
                          : log.level === 'success'
                          ? 'text-emerald-400'
                          : log.level === 'warn'
                          ? 'text-amber-400'
                          : 'text-text-secondary'
                      }
                    >
                      {log.message}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
