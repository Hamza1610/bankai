import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Play,
  Terminal,
  X,
  XCircle,
} from 'lucide-react';
import type { ExecutedTestRunResult, TestRunRecord } from '@/features/backend/types';

export interface TestResultsModalProps {
  result: ExecutedTestRunResult | null;
  historyRun?: TestRunRecord | null;
  isRunning?: boolean;
  onRerun?: (suiteName: string, command: string) => void;
  onOpenInTerminal?: (command: string) => void;
  onClose: () => void;
}

export const TestResultsModal: React.FC<TestResultsModalProps> = ({
  result,
  historyRun,
  isRunning = false,
  onRerun,
  onOpenInTerminal,
  onClose,
}) => {
  const [showRawOutput, setShowRawOutput] = useState(true);

  const summary = result?.testRun ?? historyRun;
  if (!summary) return null;

  const isPassed = summary.status === 'passed';
  const cases = result?.cases ?? [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Test Results"
    >
      <div className="w-full max-w-3xl bg-app-surface border border-app-border rounded-2xl p-6 shadow-2xl text-text-primary max-h-[88vh] flex flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              {isPassed ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-400" />
              ) : (
                <XCircle className="w-5 h-5 text-rose-400" />
              )}
              <h2 className="text-lg font-bold">{summary.suiteName}</h2>
              <span
                className={`px-2 py-0.5 rounded text-[11px] font-bold uppercase ${
                  isPassed
                    ? 'bg-emerald-950/40 text-emerald-400 border border-emerald-800/50'
                    : 'bg-rose-950/40 text-rose-400 border border-rose-800/50'
                }`}
              >
                {summary.status}
              </span>
            </div>
            <p className="text-xs font-mono text-text-muted mt-1">$ {summary.command}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close test results"
            className="p-1 text-text-muted hover:text-text-primary cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Summary Metrics Row */}
        <div className="grid grid-cols-3 gap-2.5 text-xs">
          <div className="p-2.5 rounded-xl bg-app-editor border border-app-border">
            <p className="text-[10px] uppercase tracking-wider text-text-muted">Passed</p>
            <p className="text-base font-bold text-emerald-400 mt-0.5">{summary.passedCount}</p>
          </div>
          <div className="p-2.5 rounded-xl bg-app-editor border border-app-border">
            <p className="text-[10px] uppercase tracking-wider text-text-muted">Failed</p>
            <p className="text-base font-bold text-rose-400 mt-0.5">{summary.failedCount}</p>
          </div>
          <div className="p-2.5 rounded-xl bg-app-editor border border-app-border">
            <p className="text-[10px] uppercase tracking-wider text-text-muted">Duration</p>
            <p className="text-base font-bold text-text-primary mt-0.5 flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-text-muted" />
              <span>{summary.durationMs != null ? `${summary.durationMs}ms` : '—'}</span>
            </p>
          </div>
        </div>

        {/* Parsed Case Breakdown */}
        {cases.length > 0 && (
          <div className="space-y-1.5 overflow-hidden flex flex-col">
            <p className="text-[11px] font-bold uppercase tracking-wider text-text-muted">
              Parsed Test Cases ({cases.length})
            </p>
            <div className="space-y-1 max-h-44 overflow-y-auto pr-1">
              {cases.map((tc, idx) => (
                <div
                  key={`${tc.name}-${idx}`}
                  className="px-2.5 py-1.5 rounded-lg bg-app-editor border border-app-border flex items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {tc.status === 'passed' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    ) : tc.status === 'failed' ? (
                      <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                    ) : (
                      <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    )}
                    <span className="font-mono text-text-primary truncate">{tc.name}</span>
                  </div>
                  <span className="text-[10px] uppercase font-semibold text-text-muted shrink-0">
                    {tc.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Console Output */}
        {result && (
          <div className="space-y-1.5 flex-1 min-h-0 flex flex-col">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold uppercase tracking-wider text-text-muted">
                Console Output (exit {result.exitCode})
              </p>
              <button
                type="button"
                onClick={() => setShowRawOutput((p) => !p)}
                className="text-[11px] text-[#598cf2] hover:underline cursor-pointer"
              >
                {showRawOutput ? 'Hide output' : 'Show output'}
              </button>
            </div>
            {showRawOutput && (
              <pre className="flex-1 min-h-[120px] max-h-56 rounded-xl bg-app-editor border border-app-border p-3 text-[11px] font-mono text-text-secondary overflow-auto whitespace-pre-wrap">
                {result.rawOutput || '(No stdout/stderr captured)'}
              </pre>
            )}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-app-border">
          <div className="flex items-center gap-2">
            {onOpenInTerminal && (
              <button
                type="button"
                onClick={() => {
                  onOpenInTerminal(summary.command);
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-app-elevated hover:bg-app-editor border border-app-border text-xs font-medium text-text-secondary cursor-pointer"
              >
                <Terminal className="w-3.5 h-3.5" />
                <span>Run in Terminal</span>
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            {onRerun && (
              <button
                type="button"
                disabled={isRunning}
                onClick={() => onRerun(summary.suiteName, summary.command)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#4b7beb] hover:bg-[#3d6bd6] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{isRunning ? 'Running...' : 'Re-run Suite'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-app-elevated hover:bg-app-editor border border-app-border text-xs font-medium text-text-secondary cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
