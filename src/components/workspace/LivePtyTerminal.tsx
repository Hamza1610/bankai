import React, { useEffect, useRef, useState } from 'react';
import { Terminal as TerminalIcon } from 'lucide-react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { backendApi, isTauriRuntime } from '@/features/backend/tauriApi';

interface LivePtyTerminalProps {
  projectPath: string;
  fontSizePx?: number;
  theme?: 'dark' | 'light';
}

/**
 * Full-height interactive PTY terminal session embedded inside an Editor tab.
 */
export const LivePtyTerminal: React.FC<LivePtyTerminalProps> = ({
  projectPath,
  fontSizePx = 13,
  theme = 'dark',
}) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<{ term: Terminal; fit: FitAddon; sessionId: string | null } | null>(null);
  const [fallbackLines, setFallbackLines] = useState<string[]>([]);
  const [manualInput, setManualInput] = useState('');

  useEffect(() => {
    const container = hostRef.current;
    if (!container || !isTauriRuntime()) return;

    let cancelled = false;
    let cleanupListeners: Array<() => void> = [];
    let sessionId: string | null = null;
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
      termRef.current = { term, fit, sessionId: null };
    } catch {
      return;
    }

    void (async () => {
      try {
        const info = await backendApi.ptySpawn(projectPath, term.cols || 80, term.rows || 24);
        if (cancelled) {
          void backendApi.ptyKill(info.sessionId);
          return;
        }
        sessionId = info.sessionId;
        termRef.current = { term, fit, sessionId };

        const unlistenData = await backendApi.onPtyData(info.sessionId, (chunk) => {
          term.write(chunk);
        });
        const unlistenExit = await backendApi.onPtyExit(info.sessionId, () => {
          term.writeln('\r\n[process exited]');
        });
        const dataDisp = term.onData((data) => {
          void backendApi.ptyWrite(info.sessionId, data);
        });
        cleanupListeners = [unlistenData, unlistenExit, () => dataDisp.dispose()];
      } catch (err: any) {
        const msg = typeof err === 'string' ? err : err?.message || 'Failed to spawn PTY session.';
        term.writeln(`\r\n[PTY error] ${msg}`);
      }
    })();

    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            try {
              fit.fit();
              if (sessionId) {
                void backendApi.ptyResize(sessionId, term.cols || 80, term.rows || 24);
              }
            } catch {
              // Ignore resize timing errors
            }
          })
        : null;
    observer?.observe(container);

    return () => {
      cancelled = true;
      observer?.disconnect();
      cleanupListeners.forEach((fn) => fn());
      if (sessionId && isTauriRuntime()) {
        void backendApi.ptyKill(sessionId);
      }
      term.dispose();
      termRef.current = null;
    };
  }, [projectPath]);

  useEffect(() => {
    const entry = termRef.current;
    if (!entry) return;
    try {
      entry.term.options.fontSize = fontSizePx;
      entry.fit.fit();
      if (entry.sessionId && isTauriRuntime()) {
        void backendApi.ptyResize(
          entry.sessionId,
          entry.term.cols || 80,
          entry.term.rows || 24
        );
      }
    } catch {
      // Ignore
    }
  }, [fontSizePx]);

  useEffect(() => {
    const entry = termRef.current;
    if (!entry) return;
    entry.term.options.theme =
      theme === 'light'
        ? { background: '#f9fafc', foreground: '#111827', cursor: '#3b82f6' }
        : { background: '#14171f', foreground: '#e5e7eb', cursor: '#598cf2' };
  }, [theme]);

  if (isTauriRuntime()) {
    return (
      <div
        aria-label="Editor Terminal Viewport"
        ref={hostRef}
        className="flex-1 w-full h-full bg-app-editor p-3 overflow-hidden"
      />
    );
  }

  return (
    <div
      aria-label="Editor Terminal Viewport"
      style={{ fontSize: `${fontSizePx}px` }}
      className="flex-1 bg-app-editor p-4 font-mono text-text-secondary flex flex-col justify-between overflow-auto"
    >
      <div className="space-y-1">
        <p className="text-text-muted">
          <TerminalIcon className="w-3.5 h-3.5 inline mr-1.5 text-[#598cf2]" />
          Editor PTY terminal ready at <span className="text-text-primary">{projectPath}</span>{' '}
          (live host shell spawns inside Tauri runtime)
        </p>
        {fallbackLines.map((line, i) => (
          <p key={i} className={line.startsWith('$') ? 'text-emerald-400' : 'text-text-secondary'}>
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
          placeholder="Type command in editor terminal..."
          className="flex-1 bg-transparent text-text-primary focus:outline-none"
        />
      </form>
    </div>
  );
};
