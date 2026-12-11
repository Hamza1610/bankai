import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, Lock, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import type { ContributionProfileRecord } from '@/features/backend/types';
import {
  COORDINATOR_TOOL_NAMES,
  parsePolicyRules,
  serializePolicyRules,
  validateAuthorshipText,
} from '@/features/policy/policyEngine';

export interface PolicyEditorModalProps {
  projectId: string;
  profile: ContributionProfileRecord | null;
  onSave: (nextProfile: ContributionProfileRecord) => Promise<void> | void;
  onClose: () => void;
}

const TIER_INFO: Array<{
  id: 'strict' | 'standard' | 'permissive';
  title: string;
  desc: string;
}> = [
  {
    id: 'strict',
    title: 'Strict AI Policy',
    desc: 'Zero AI commit or PR text. AI strictly guides, navigates symbols, and critiques human-written diffs.',
  },
  {
    id: 'standard',
    title: 'Standard AI Policy',
    desc: 'Human-authored commits enforced by default; optional non-strict warnings.',
  },
  {
    id: 'permissive',
    title: 'Permissive Policy',
    desc: 'Optional commit/PR assistance allowed while custom pattern blocks remain active.',
  },
];

export const PolicyEditorModal: React.FC<PolicyEditorModalProps> = ({
  projectId,
  profile,
  onSave,
  onClose,
}) => {
  const parsed = parsePolicyRules(profile);
  const [policyTier, setPolicyTier] = useState<'strict' | 'standard' | 'permissive'>(
    profile?.policyTier ?? 'standard'
  );
  const [allowAiCommitText, setAllowAiCommitText] = useState<boolean>(
    profile?.allowAiCommitText ?? false
  );
  const [allowAiPrText, setAllowAiPrText] = useState<boolean>(profile?.allowAiPrText ?? false);
  const [blockedTools, setBlockedTools] = useState<string[]>(parsed.blockedTools);
  const [blockedPatternsText, setBlockedPatternsText] = useState<string>(
    parsed.blockedPatterns.join('\n')
  );
  const [sampleText, setSampleText] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const previewProfile: ContributionProfileRecord = {
    id: profile?.id || 'draft-policy',
    projectId,
    policyTier,
    allowAiCommitText: policyTier === 'strict' ? false : allowAiCommitText,
    allowAiPrText: policyTier === 'strict' ? false : allowAiPrText,
    sourcePath: profile?.sourcePath ?? 'Manual policy override',
    rulesJson: serializePolicyRules({
      strictHumanAuthorship: policyTier !== 'permissive',
      blockedTools,
      blockedPatterns: blockedPatternsText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
      detectedFrom: parsed.detectedFrom,
    }),
    updatedAt: Date.now(),
  };

  const sampleCheck = sampleText.trim()
    ? validateAuthorshipText(sampleText, previewProfile, 'commit')
    : null;

  const toggleBlockedTool = (tool: string) => {
    setBlockedTools((prev) =>
      prev.includes(tool) ? prev.filter((item) => item !== tool) : [...prev, tool]
    );
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      await onSave(previewProfile);
      onClose();
    } catch (err: any) {
      setSaveError(typeof err === 'string' ? err : err?.message || 'Failed saving policy.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Contribution Policy"
    >
      <div className="w-full max-w-xl bg-app-surface border border-app-border rounded-2xl p-6 shadow-2xl text-text-primary max-h-[88vh] overflow-y-auto space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-amber-400" />
            <h2 className="text-lg font-bold">Contribution Policy &amp; Tool Firewall</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close policy modal"
            className="p-1 text-text-muted hover:text-text-primary cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tier Selector */}
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-text-muted">Policy Tier</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {TIER_INFO.map((tier) => {
              const selected = policyTier === tier.id;
              return (
                <button
                  key={tier.id}
                  type="button"
                  onClick={() => {
                    setPolicyTier(tier.id);
                    if (tier.id === 'strict') {
                      setAllowAiCommitText(false);
                      setAllowAiPrText(false);
                    }
                  }}
                  className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#4066b3]/20 border-[#598cf2] text-text-primary'
                      : 'bg-app-editor border-app-border text-text-secondary hover:bg-app-elevated'
                  }`}
                >
                  <p className="text-xs font-semibold">{tier.title}</p>
                  <p className="text-[11px] text-text-muted mt-1 leading-snug">{tier.desc}</p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Authorship Controls */}
        <div className="rounded-xl bg-app-editor border border-app-border p-3.5 space-y-2.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-text-muted">
            Authorship Guardrails
          </p>
          <label className="flex items-center justify-between gap-3 text-xs text-text-secondary cursor-pointer">
            <span>Allow AI-assisted commit text</span>
            <input
              type="checkbox"
              disabled={policyTier === 'strict'}
              checked={policyTier === 'strict' ? false : allowAiCommitText}
              onChange={(e) => setAllowAiCommitText(e.target.checked)}
              className="accent-[#4b7beb]"
            />
          </label>
          <label className="flex items-center justify-between gap-3 text-xs text-text-secondary cursor-pointer">
            <span>Allow AI-assisted pull request descriptions</span>
            <input
              type="checkbox"
              disabled={policyTier === 'strict'}
              checked={policyTier === 'strict' ? false : allowAiPrText}
              onChange={(e) => setAllowAiPrText(e.target.checked)}
              className="accent-[#4b7beb]"
            />
          </label>
          {policyTier === 'strict' && (
            <p className="text-[11px] text-amber-400 flex items-center gap-1.5">
              <Lock className="w-3 h-3 shrink-0" />
              <span>Strict tier locks AI commit &amp; PR authorship flags disabled.</span>
            </p>
          )}
        </div>

        {/* Tool Firewall */}
        <div className="rounded-xl bg-app-editor border border-app-border p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-text-muted">
              Tool &amp; Subagent Firewall (Checked = Blocked)
            </p>
            <span className="text-[11px] font-mono text-text-muted">
              Write tools always blocked
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {COORDINATOR_TOOL_NAMES.map((tool) => (
              <label
                key={tool}
                className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-app-surface border border-app-border text-xs font-mono text-text-secondary cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={blockedTools.includes(tool)}
                  onChange={() => toggleBlockedTool(tool)}
                  className="accent-rose-500"
                />
                <span>{tool}</span>
              </label>
            ))}
          </div>
        </div>

        {/* Custom Blocked Patterns */}
        <div className="space-y-1.5">
          <label
            htmlFor="policy-blocked-patterns"
            className="block text-xs font-semibold uppercase tracking-wider text-text-muted"
          >
            Custom Blocked Commit / PR Phrases (One per line)
          </label>
          <textarea
            id="policy-blocked-patterns"
            rows={2}
            value={blockedPatternsText}
            onChange={(e) => setBlockedPatternsText(e.target.value)}
            placeholder="WIP DO NOT MERGE&#10;Signed-off-by: AI"
            className="w-full rounded-xl bg-app-editor border border-app-border p-2.5 text-xs font-mono text-text-primary focus:outline-none focus:border-[#598cf2]"
          />
        </div>

        {/* Live Text Screener Preview */}
        <div className="rounded-xl bg-app-editor border border-app-border p-3 space-y-2">
          <label
            htmlFor="policy-screener-input"
            className="block text-xs font-semibold text-text-secondary"
          >
            Test Authorship Rule Validator
          </label>
          <input
            id="policy-screener-input"
            type="text"
            value={sampleText}
            onChange={(e) => setSampleText(e.target.value)}
            placeholder="Paste sample commit message to test..."
            className="w-full rounded-lg bg-app-surface border border-app-border px-2.5 py-1.5 text-xs text-text-primary focus:outline-none focus:border-[#598cf2]"
          />
          {sampleCheck && (
            <div
              className={`flex items-start gap-2 text-xs p-2 rounded-lg border ${
                sampleCheck.allowed
                  ? 'bg-emerald-950/30 border-emerald-800/50 text-emerald-400'
                  : 'bg-[var(--alert-error-bg)] border-[var(--alert-error-border)] text-[var(--alert-error-text)]'
              }`}
            >
              {sampleCheck.allowed ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
              )}
              <span>
                {sampleCheck.issues.length > 0
                  ? sampleCheck.issues[0].message
                  : 'Passes repository contribution policy.'}
              </span>
            </div>
          )}
        </div>

        {profile?.sourcePath && (
          <p className="text-[11px] font-mono text-text-muted">Source: {profile.sourcePath}</p>
        )}

        {saveError && (
          <div
            role="alert"
            className="p-2.5 rounded-xl bg-[var(--alert-error-bg)] border border-[var(--alert-error-border)] text-[var(--alert-error-text)] text-xs flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-500" />
            <span>{saveError}</span>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-app-elevated hover:bg-app-surface border border-app-border text-xs font-medium text-text-secondary cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="px-4 py-2 rounded-xl bg-[#4b7beb] hover:bg-[#3d6bd6] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Policy'}
          </button>
        </div>
      </div>
    </div>
  );
};
