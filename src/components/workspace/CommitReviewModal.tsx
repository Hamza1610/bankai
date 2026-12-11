import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  GitBranch,
  GitCommit,
  Minus,
  Plus,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  ContributionProfileRecord,
  GitStatusEntry,
  PolicyValidationResult,
} from '@/features/backend/types';
import { validateAuthorshipText } from '@/features/policy/policyEngine';

export interface CommitReviewModalProps {
  projectName: string;
  activeBranch: string;
  profile: ContributionProfileRecord | null;
  gitStatus: GitStatusEntry[];
  onStageFiles: (paths: string[]) => Promise<void>;
  onUnstageFiles: (paths: string[]) => Promise<void>;
  onLoadStagedDiff: () => Promise<string>;
  onValidateCommitText?: (text: string) => Promise<PolicyValidationResult>;
  onCommitReviewed: (message: string, humanAttested: boolean) => Promise<string>;
  onClose: () => void;
}

export const CommitReviewModal: React.FC<CommitReviewModalProps> = ({
  projectName,
  activeBranch,
  profile,
  gitStatus,
  onStageFiles,
  onUnstageFiles,
  onLoadStagedDiff,
  onValidateCommitText,
  onCommitReviewed,
  onClose,
}) => {
  const [message, setMessage] = useState('');
  const [humanAttested, setHumanAttested] = useState(false);
  const [stagedDiff, setStagedDiff] = useState('');
  const [loadingDiff, setLoadingDiff] = useState(false);
  const [isMutatingStage, setIsMutatingStage] = useState(false);
  const [isCommitting, setIsCommitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [committedSha, setCommittedSha] = useState<string | null>(null);
  const [remoteValidation, setRemoteValidation] = useState<PolicyValidationResult | null>(null);

  const stagedEntries = gitStatus.filter((e) => Boolean(e.staged));
  const unstagedEntries = gitStatus.filter((e) => !e.staged);

  const localValidation = message.trim()
    ? validateAuthorshipText(message, profile, 'commit')
    : null;
  const activeValidation = remoteValidation ?? localValidation;

  useEffect(() => {
    let cancelled = false;
    setLoadingDiff(true);
    void onLoadStagedDiff()
      .then((diff) => {
        if (!cancelled) setStagedDiff(diff);
      })
      .catch(() => {
        if (!cancelled) setStagedDiff('');
      })
      .finally(() => {
        if (!cancelled) setLoadingDiff(false);
      });
    return () => {
      cancelled = true;
    };
  }, [gitStatus, onLoadStagedDiff]);

  useEffect(() => {
    setRemoteValidation(null);
  }, [message]);

  const handleStage = async (paths: string[]) => {
    if (paths.length === 0) return;
    setIsMutatingStage(true);
    setError(null);
    try {
      await onStageFiles(paths);
    } catch (err: any) {
      setError(typeof err === 'string' ? err : err?.message || 'Failed staging files.');
    } finally {
      setIsMutatingStage(false);
    }
  };

  const handleUnstage = async (paths: string[]) => {
    if (paths.length === 0) return;
    setIsMutatingStage(true);
    setError(null);
    try {
      await onUnstageFiles(paths);
    } catch (err: any) {
      setError(typeof err === 'string' ? err : err?.message || 'Failed unstaging files.');
    } finally {
      setIsMutatingStage(false);
    }
  };

  const handleCommit = async () => {
    setError(null);
    const localCheck = validateAuthorshipText(message, profile, 'commit');
    if (!localCheck.allowed) {
      setError(localCheck.issues[0]?.message || 'Commit blocked by contribution policy.');
      return;
    }

    if (onValidateCommitText) {
      const serverCheck = await onValidateCommitText(message);
      setRemoteValidation(serverCheck);
      if (!serverCheck.allowed) {
        setError(serverCheck.issues[0]?.message || 'Commit rejected by backend policy check.');
        return;
      }
    }

    if (!humanAttested) {
      setError('Human authorship attestation is required before creating a commit.');
      return;
    }

    setIsCommitting(true);
    try {
      const sha = await onCommitReviewed(message.trim(), humanAttested);
      setCommittedSha(sha);
    } catch (err: any) {
      setError(typeof err === 'string' ? err : err?.message || 'Failed creating commit.');
    } finally {
      setIsCommitting(false);
    }
  };

  const canSubmit =
    !isCommitting &&
    !committedSha &&
    humanAttested &&
    stagedEntries.length > 0 &&
    Boolean(message.trim()) &&
    (activeValidation ? activeValidation.allowed : true);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Commit Review"
    >
      <div className="w-full max-w-3xl bg-app-surface border border-app-border rounded-2xl p-6 shadow-2xl text-text-primary max-h-[90vh] overflow-y-auto space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2">
              <GitCommit className="w-5 h-5 text-[#598cf2]" />
              <h2 className="text-lg font-bold">Policy-Enforced Commit Review</h2>
            </div>
            <p className="text-xs text-text-muted mt-0.5 flex items-center gap-1.5">
              <span>{projectName}</span>
              <span>·</span>
              <GitBranch className="w-3 h-3 text-[#598cf2]" />
              <span className="font-mono">{activeBranch}</span>
              <span>·</span>
              <ShieldCheck className="w-3 h-3 text-amber-400" />
              <span className="text-amber-400 font-medium capitalize">
                {profile?.policyTier ?? 'standard'} policy
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close commit review"
            className="p-1 text-text-muted hover:text-text-primary cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Staged vs Unstaged Files */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="rounded-xl bg-app-editor border border-app-border p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                Staged Changes ({stagedEntries.length})
              </span>
              {stagedEntries.length > 0 && (
                <button
                  type="button"
                  disabled={isMutatingStage}
                  onClick={() => void handleUnstage(stagedEntries.map((e) => e.relativePath))}
                  className="text-[11px] text-text-muted hover:text-text-primary cursor-pointer"
                >
                  Unstage All
                </button>
              )}
            </div>
            {stagedEntries.length === 0 ? (
              <p className="text-xs text-text-muted">No files staged yet.</p>
            ) : (
              <div className="space-y-1 max-h-36 overflow-y-auto">
                {stagedEntries.map((entry) => (
                  <div
                    key={`staged-${entry.relativePath}`}
                    className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-app-surface border border-app-border text-xs"
                  >
                    <span className="font-mono text-text-secondary truncate">{entry.relativePath}</span>
                    <button
                      type="button"
                      disabled={isMutatingStage}
                      onClick={() => void handleUnstage([entry.relativePath])}
                      aria-label={`Unstage ${entry.relativePath}`}
                      className="p-0.5 text-text-muted hover:text-rose-400 cursor-pointer shrink-0"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl bg-app-editor border border-app-border p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-amber-400">
                Unstaged Changes ({unstagedEntries.length})
              </span>
              {unstagedEntries.length > 0 && (
                <button
                  type="button"
                  disabled={isMutatingStage}
                  onClick={() => void handleStage(unstagedEntries.map((e) => e.relativePath))}
                  className="text-[11px] text-[#598cf2] hover:underline cursor-pointer"
                >
                  Stage All
                </button>
              )}
            </div>
            {unstagedEntries.length === 0 ? (
              <p className="text-xs text-text-muted">No unstaged modifications.</p>
            ) : (
              <div className="space-y-1 max-h-36 overflow-y-auto">
                {unstagedEntries.map((entry) => (
                  <div
                    key={`unstaged-${entry.relativePath}`}
                    className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-app-surface border border-app-border text-xs"
                  >
                    <span className="font-mono text-text-secondary truncate">{entry.relativePath}</span>
                    <button
                      type="button"
                      disabled={isMutatingStage}
                      onClick={() => void handleStage([entry.relativePath])}
                      aria-label={`Stage ${entry.relativePath}`}
                      className="p-0.5 text-text-muted hover:text-emerald-400 cursor-pointer shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Staged Diff Preview */}
        <div className="space-y-1.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-text-muted">
            Staged Diff Preview
          </p>
          <pre className="rounded-xl bg-app-editor border border-app-border p-3 text-[11px] font-mono text-text-secondary max-h-40 overflow-auto whitespace-pre-wrap">
            {loadingDiff
              ? 'Loading staged diff...'
              : stagedDiff.trim() || 'Stage files above to inspect the commit diff.'}
          </pre>
        </div>

        {/* Commit Message + Live Authorship Screening */}
        <div className="space-y-2">
          <label
            htmlFor="commit-review-message"
            className="block text-xs font-semibold uppercase tracking-wider text-text-muted"
          >
            Human-Authored Commit Message
          </label>
          <textarea
            id="commit-review-message"
            rows={3}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="subsystem: describe why this change is needed in your own words"
            className="w-full rounded-xl bg-app-editor border border-app-border p-3 text-xs sm:text-sm font-mono text-text-primary focus:outline-none focus:border-[#598cf2]"
          />

          {activeValidation && activeValidation.issues.length > 0 && (
            <div className="space-y-1.5">
              {activeValidation.issues.map((issue, idx) => (
                <div
                  key={`${issue.code}-${idx}`}
                  role="alert"
                  className={`p-2.5 rounded-xl border text-xs flex items-start gap-2 ${
                    issue.severity === 'error'
                      ? 'bg-[var(--alert-error-bg)] border-[var(--alert-error-border)] text-[var(--alert-error-text)]'
                      : 'bg-amber-950/35 border-amber-800/50 text-amber-300'
                  }`}
                >
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
                  <span>{issue.message}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Human Authorship Confirmation */}
        <label className="flex items-start gap-2.5 p-3 rounded-xl bg-app-editor border border-app-border text-xs text-text-secondary cursor-pointer">
          <input
            type="checkbox"
            checked={humanAttested}
            onChange={(e) => setHumanAttested(e.target.checked)}
            className="mt-0.5 accent-[#4b7beb]"
          />
          <span>
            I confirm these staged changes and commit message were authored and reviewed by a human
            contributor in compliance with repository rules.
          </span>
        </label>

        {error && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-[var(--alert-error-bg)] border border-[var(--alert-error-border)] text-[var(--alert-error-text)] text-xs flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-500" />
            <span>{error}</span>
          </div>
        )}

        {committedSha && (
          <div className="p-3 rounded-xl bg-emerald-950/35 border border-emerald-800/60 text-emerald-400 text-xs flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Commit created cleanly:</span>
              <span className="font-mono font-bold">{committedSha}</span>
            </span>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-app-elevated hover:bg-app-surface border border-app-border text-xs font-medium text-text-secondary cursor-pointer"
          >
            {committedSha ? 'Done' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={() => void handleCommit()}
            className="px-4 py-2 rounded-xl bg-[#4b7beb] hover:bg-[#3d6bd6] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            {isCommitting ? 'Committing...' : 'Confirm & Commit'}
          </button>
        </div>
      </div>
    </div>
  );
};
