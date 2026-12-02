import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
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
  pendingCommand?: { command: string; seq: number } | null;
  clearSeq?: number;
  newTerminalSeq?: number;
  onSelectTab: (tab: BottomPanelTab) => void;
  onToggleCollapse: () => void;
  onLog: (entry: Omit<OutputLogEntry, 'id' | 'timestamp'>) => void;
}

export const TerminalPanel: React.FC<TerminalPanelProps> = ({
  projectPath,
  activeTab,
  isCollapsed,
  outputLogs,
  problems,
  fontSizePx = 13,
  pendingCommand,
  clearSeq = 0,
  newTerminalSeq = 0,
  onSelectTab,
  onToggleCollapse,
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
        theme: {
          background: '#14171f',
          foreground: '#e5e7eb',
          cursor: '#598cf2',
        },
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
      className={`bg-app-surface border-t border-app-border flex flex-col shrink-0 transition-all ${
        isCollapsed ? 'h-9' : 'h-52'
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
                ? 'border-[#598cf2] text-white font-semibold'
                : 'border-transparent text-[#878fa1] hover:text-white'
            }`}
          >
            TERMINAL
          </button>
          <button
            type="button"
            onClick={() => onSelectTab('problems')}
            className={`h-9 border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'problems'
                ? 'border-[#598cf2] text-white font-semibold'
                : 'border-transparent text-[#878fa1] hover:text-white'
            }`}
          >
            <span>PROBLEMS</span>
            {problems.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-[#252b3a] text-[10px] text-amber-400">
                {problems.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => onSelectTab('output')}
            className={`h-9 border-b-2 transition-colors cursor-pointer ${
              activeTab === 'output'
                ? 'border-[#598cf2] text-white font-semibold'
                : 'border-transparent text-[#878fa1] hover:text-white'
            }`}
          >
            OUTPUT
          </button>
        </div>

        <div className="flex items-center gap-3 text-xs text-[#878fa1]">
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
                      : 'bg-[#14171f] text-[#878fa1] hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          )}

          <span className="hidden sm:inline font-mono text-[#a0a8b9]">
            {activeTerm?.label || 'host bash'}
          </span>
          <span className="hidden md:inline text-[#6b7280]">{platformLabel}</span>

          <button
            type="button"
            onClick={handleAddTerminal}
            title="New Terminal"
            aria-label="New Terminal"
            className="p-1 rounded hover:bg-[#2b3548] hover:text-white cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleKillActiveTerminal}
            title="Kill Terminal"
            aria-label="Kill Terminal"
            className="p-1 rounded hover:bg-[#2b3548] hover:text-rose-400 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onToggleCollapse}
            title={isCollapsed ? 'Expand bottom panel' : 'Collapse bottom panel'}
            aria-label={isCollapsed ? 'Expand bottom panel' : 'Collapse bottom panel'}
            className="p-1 rounded hover:bg-[#2b3548] hover:text-white cursor-pointer"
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
              <div className="flex-1 p-3 font-mono text-xs text-[#d1d5db] flex flex-col justify-between overflow-auto">
                <div className="space-y-1">
                  <p className="text-[#878fa1]">
                    <TerminalIcon className="w-3.5 h-3.5 inline mr-1.5 text-[#598cf2]" />
                    PTY terminal ready at <span className="text-white">{projectPath}</span> (live host shell spawns inside Tauri runtime)
                  </p>
                  {fallbackLines.map((line, i) => (
                    <p
                      key={i}
                      className={line.startsWith('$') ? 'text-emerald-400' : 'text-[#a0a8b9]'}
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
                  className="flex items-center gap-2 pt-2 border-t border-[#1f2430]"
                >
                  <span className="text-emerald-400">$</span>
                  <input
                    type="text"
                    value={manualInput}
                    onChange={(e) => setManualInput(e.target.value)}
                    placeholder="Type command..."
                    className="flex-1 bg-transparent text-white focus:outline-none"
                  />
                </form>
              </div>
            )
          )}

          {activeTab === 'problems' && (
            <div className="flex-1 overflow-y-auto p-3 space-y-2 text-xs">
              {problems.length === 0 ? (
                <p className="text-[#878fa1]">No workspace problems or policy violations detected.</p>
              ) : (
                problems.map((prob) => (
                  <div
                    key={prob.id}
                    className="px-3 py-2 rounded-lg bg-[#1f2430] border border-[#2b3245] flex items-start gap-2.5"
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
                      <p className="text-white">{prob.message}</p>
                      <p className="text-[#878fa1] text-[11px] mt-0.5">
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
                <p className="text-[#878fa1]">No workspace output recorded yet.</p>
              ) : (
                outputLogs.map((log) => (
                  <div key={log.id} className="flex items-start gap-2">
                    <span className="text-[#6b7280] shrink-0">[{log.timestamp}]</span>
                    <span className="text-[#598cf2] shrink-0">[{log.source}]</span>
                    <span
                      className={
                        log.level === 'error'
                          ? 'text-rose-400'
                          : log.level === 'success'
                          ? 'text-emerald-400'
                          : log.level === 'warn'
                          ? 'text-amber-400'
                          : 'text-[#d1d5db]'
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
