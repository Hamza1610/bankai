import React, { useState } from 'react';
import { AlertCircle, ArrowLeft, Eye, EyeOff, ExternalLink, Loader2, Globe } from 'lucide-react';
import { backendApi, isTauriRuntime } from '@/features/backend/tauriApi';
import type { HostVerificationResult } from '@/features/backend/types';
import { GitForgeType, getGitForgeClient } from '@/features/git-providers';
import {
  BankaiLogo,
  GitHubIcon,
  GitLabIcon,
  ForgejoIcon,
} from '@/components/common/BrandIcons';

interface AccessTokenModalProps {
  provider: GitForgeType;
  mode?: 'setup' | 'settings';
  onConnect: (account: string, token: string, instanceUrl?: string) => Promise<void> | void;
  onCancel: () => void;
  onSwitchToOAuth?: () => void;
  isValidating?: boolean;
  serverError?: string | null;
  onClearError?: () => void;
  initialInstanceUrl?: string;
  verifyHostFn?: (instanceUrl: string, userAgent: string) => Promise<HostVerificationResult>;
}

export const AccessTokenModal: React.FC<AccessTokenModalProps> = ({
  provider,
  mode = 'setup',
  onConnect,
  onCancel,
  onSwitchToOAuth,
  isValidating = false,
  serverError = null,
  onClearError,
  initialInstanceUrl,
  verifyHostFn = (url, ua) => backendApi.verifyHostInBrowser(url, ua),
}) => {
  const client = getGitForgeClient(provider);
  const [token, setToken] = useState('');
  const [instanceUrl, setInstanceUrl] = useState(
    initialInstanceUrl ||
      (provider === 'forgejo' ? 'https://codeberg.org' : provider === 'gitlab' ? 'https://gitlab.com' : '')
  );
  const [showToken, setShowToken] = useState(false);
  const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isVerifyingHost, setIsVerifyingHost] = useState(false);

  const isTokenEmpty = hasAttemptedSubmit && !token.trim();
  const isFormIncomplete = !token.trim();

  const getProviderName = () => {
    if (provider === 'github') return 'GitHub';
    if (provider === 'gitlab') return 'GitLab';
    return 'Forgejo';
  };

  const renderProviderIcon = () => {
    if (provider === 'github') {
      return (
        <div className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center text-text-primary">
          <GitHubIcon className="w-4 h-4" />
        </div>
      );
    }
    if (provider === 'gitlab') {
      return (
        <div className="w-7 h-7 rounded-lg bg-[#241c1c] flex items-center justify-center">
          <GitLabIcon className="w-4 h-4" />
        </div>
      );
    }
    return (
      <div className="w-7 h-7 rounded-lg bg-[#2b1f1a] flex items-center justify-center">
        <ForgejoIcon className="w-4 h-4" />
      </div>
    );
  };

  const resolvedTargetUrl =
    provider === 'github'
      ? initialInstanceUrl || client.defaultInstanceUrl
      : instanceUrl.trim() || client.defaultInstanceUrl;

  const activeError = errorMessage || serverError;
  const needsBrowserVerification = Boolean(
    serverError && /human.?verification|verify you.*human|anti-bot/i.test(serverError)
  );
  const canOpenBrowserVerification =
    needsBrowserVerification && (isTauriRuntime() || verifyHostFn !== undefined);

  const handleBrowserVerification = async () => {
    setErrorMessage(null);
    onClearError?.();
    setIsVerifyingHost(true);
    try {
      const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
      const res = await verifyHostFn(resolvedTargetUrl, ua);
      if (!res.verified) {
        setErrorMessage(
          'Verification window closed before host verification finished. Complete the check in the popup window before closing it.'
        );
        return;
      }
      await onConnect('', token.trim(), resolvedTargetUrl);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to verify host in browser window.');
    } finally {
      setIsVerifyingHost(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setHasAttemptedSubmit(true);

    if (isFormIncomplete) {
      setErrorMessage('Enter your personal access token to continue.');
      return;
    }

    setErrorMessage(null);
    await onConnect('', token.trim(), resolvedTargetUrl);
  };

  return (
    <div className="h-screen overflow-y-auto overflow-x-hidden w-full bg-app-bg text-text-primary px-6 sm:px-10 md:px-14 lg:px-20 py-5 md:py-7 select-none">
      <div className="min-h-full w-full flex flex-col justify-between">
      {/* Top Header */}
      <div className="w-full flex items-center justify-between pb-4 shrink-0">
        <div className="flex items-center gap-3">
          <span className="text-2xl font-bold tracking-tight text-text-primary">Bankai</span>
          <div className="w-8 h-8 rounded-lg bg-app-surface border border-app-border flex items-center justify-center">
            <BankaiLogo className="w-5 h-5 text-[#598cf2]" />
          </div>
          <span className="text-xs font-semibold tracking-wider uppercase text-text-muted ml-1">
            {mode === 'settings' ? 'SETTINGS / ACCOUNTS' : 'SETUP / ACCOUNT ACCESS'}
          </span>
        </div>

        {mode === 'settings' ? (
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-text-secondary hover:text-text-primary transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to settings</span>
          </button>
        ) : (
          <span className="text-sm font-medium text-text-muted">Step 2 of 4</span>
        )}
      </div>

      {/* Main Centered Form Card */}
      <div className="w-full max-w-lg mx-auto my-auto">
        <div className="bg-app-surface border border-app-border rounded-2xl p-8 sm:p-9 shadow-2xl">
          <h1 className="text-2xl sm:text-3xl font-bold text-text-primary mb-3">
            Use an access token
          </h1>

          {/* Provider Identifier */}
          <div className="flex items-center gap-2.5 mb-3">
            {renderProviderIcon()}
            <span className="text-base font-semibold text-text-primary">
              {getProviderName()}
            </span>
          </div>

          <div className="text-xs sm:text-sm text-text-secondary leading-relaxed mb-6">
            <p>Use a token with access only to the repositories you need.</p>
            <p>Your account username is auto-detected from your token.</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Optional Instance URL for GitLab & Forgejo/Gitea */}
            {(provider === 'gitlab' || provider === 'forgejo') && (
              <div>
                <label className="block text-xs font-semibold text-text-muted mb-2 flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5" />
                  <span>Instance URL</span>
                </label>
                <input
                  type="text"
                  value={instanceUrl}
                  onChange={(e) => {
                    setInstanceUrl(e.target.value);
                    if (serverError) onClearError?.();
                  }}
                  placeholder={client.defaultInstanceUrl}
                  className="w-full px-4 py-3 rounded-xl bg-app-editor border border-app-border text-text-primary text-base font-mono focus:outline-none focus:border-[#598cf2]"
                />
              </div>
            )}

            {/* Personal access token */}
            <div>
              <label className="block text-xs font-semibold text-text-muted mb-2">
                Personal access token
              </label>
              <div className="relative flex items-center">
                <input
                  type={showToken ? 'text' : 'password'}
                  value={token}
                  onChange={(e) => {
                    setToken(e.target.value);
                    if (errorMessage) setErrorMessage(null);
                    if (serverError) onClearError?.();
                  }}
                  placeholder="Paste your personal access token"
                  className={`w-full pl-4 pr-12 py-3 rounded-xl bg-app-editor text-text-primary text-base font-mono focus:outline-none transition-colors ${
                    isTokenEmpty || serverError
                      ? 'border border-red-600/70 focus:border-red-500'
                      : 'border border-app-border focus:border-[#598cf2]'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowToken(!showToken)}
                  className="absolute right-3.5 p-1 text-text-muted hover:text-text-primary transition-colors cursor-pointer"
                  title={showToken ? 'Hide token' : 'Show token'}
                >
                  {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Inline Empty Fields Validation Notice */}
            {hasAttemptedSubmit && isFormIncomplete && (
              <div className="flex items-center gap-2 pt-1 text-xs text-red-400">
                <span className="w-0.5 h-3.5 bg-red-500 rounded-full shrink-0" />
                <span>Enter your personal access token to continue.</span>
              </div>
            )}

            {/* Inline API / Token Verification Error Notice */}
            {activeError && !(hasAttemptedSubmit && isFormIncomplete) && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-950/40 border border-rose-800/60 flex flex-col gap-2.5 text-rose-300 text-xs sm:text-sm"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                  <span>{activeError}</span>
                </div>
                {canOpenBrowserVerification && (
                  <button
                    type="button"
                    disabled={isVerifyingHost || isValidating}
                    onClick={() => void handleBrowserVerification()}
                    className="self-start inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-app-elevated hover:bg-app-elevated border border-app-borderFocus text-xs font-semibold text-text-primary cursor-pointer disabled:opacity-60"
                  >
                    {isVerifyingHost ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ExternalLink className="w-3.5 h-3.5 text-[#598cf2]" />
                    )}
                    <span>
                      {isVerifyingHost
                        ? 'Waiting for verification window...'
                        : 'Verify in Browser Window & Retry'}
                    </span>
                  </button>
                )}
              </div>
            )}

            <p className="text-xs text-text-muted pt-1">
              Your token stays encrypted on this device.
            </p>

            {/* Primary Action Button */}
            <div className="pt-2">
              <button
                type="submit"
                disabled={isValidating || (hasAttemptedSubmit && isFormIncomplete)}
                className={`w-full py-3.5 px-6 rounded-xl font-semibold text-sm transition-all shadow-md flex items-center justify-center gap-2 ${
                  hasAttemptedSubmit && isFormIncomplete
                    ? 'bg-app-elevated text-text-muted cursor-not-allowed'
                    : 'bg-[#4b7beb] hover:bg-[#3d6bd6] text-white active:scale-[0.99] cursor-pointer'
                }`}
              >
                {isValidating && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {isValidating
                    ? 'Validating token...'
                    : hasAttemptedSubmit && isFormIncomplete
                    ? 'Enter access token to connect'
                    : 'Connect account'}
                </span>
              </button>
            </div>

            {/* Secondary Buttons Row */}
            {mode === 'settings' ? (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={onCancel}
                  className="w-full py-3 px-4 rounded-xl bg-app-elevated hover:bg-app-elevated border border-app-border text-text-primary font-medium text-sm transition-colors cursor-pointer text-center"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 pt-2">
                <button
                  type="button"
                  onClick={onCancel}
                  className="w-full py-3 px-4 rounded-xl bg-app-elevated hover:bg-app-elevated border border-app-border text-text-primary font-medium text-sm transition-colors cursor-pointer text-center"
                >
                  Cancel
                </button>

                <button
                  type="button"
                  onClick={() => onSwitchToOAuth?.()}
                  className="w-full py-3 px-4 rounded-xl bg-app-elevated hover:bg-app-elevated border border-app-border text-text-primary font-medium text-sm transition-colors cursor-pointer text-center"
                >
                  Use OAuth instead
                </button>
              </div>
            )}
          </form>
        </div>
      </div>

      {/* Bottom Subtitle Caption */}
      <div className="w-full text-center text-xs text-text-muted pt-6">
        Token entry and validation are stored securely locally.
      </div>
      </div>
    </div>
  );
};
