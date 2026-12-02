import React, { useState } from 'react';
import { AlertCircle, Eye, EyeOff, Loader2, Globe } from 'lucide-react';
import { GitForgeType, getGitForgeClient } from '@/features/git-providers';
import {
  BankaiLogo,
  GitHubIcon,
  GitLabIcon,
  ForgejoIcon,
} from '@/components/common/BrandIcons';

interface AccessTokenModalProps {
  provider: GitForgeType;
  onConnect: (account: string, token: string, instanceUrl?: string) => Promise<void> | void;
  onCancel: () => void;
  onSwitchToOAuth: () => void;
  isValidating?: boolean;
  serverError?: string | null;
  onClearError?: () => void;
  initialInstanceUrl?: string;
}

export const AccessTokenModal: React.FC<AccessTokenModalProps> = ({
  provider,
  onConnect,
  onCancel,
  onSwitchToOAuth,
  isValidating = false,
  serverError = null,
  onClearError,
  initialInstanceUrl,
}) => {
  const client = getGitForgeClient(provider);
  const [accountName, setAccountName] = useState('');
  const [token, setToken] = useState('');
  const [instanceUrl, setInstanceUrl] = useState(
    initialInstanceUrl ||
      (provider === 'forgejo' ? 'https://codeberg.org' : provider === 'gitlab' ? 'https://gitlab.com' : '')
  );
  const [showToken, setShowToken] = useState(false);
  const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isAccountEmpty = hasAttemptedSubmit && !accountName.trim();
  const isTokenEmpty = hasAttemptedSubmit && !token.trim();
  const isFormIncomplete = !accountName.trim() || !token.trim();

  const getProviderName = () => {
    if (provider === 'github') return 'GitHub';
    if (provider === 'gitlab') return 'GitLab';
    return 'Forgejo';
  };

  const renderProviderIcon = () => {
    if (provider === 'github') {
      return (
        <div className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center text-white">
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setHasAttemptedSubmit(true);

    if (isFormIncomplete) {
      setErrorMessage('Enter your account name and access token to continue.');
      return;
    }

    setErrorMessage(null);
    const resolvedUrl =
      provider === 'github'
        ? initialInstanceUrl || client.defaultInstanceUrl
        : instanceUrl.trim() || client.defaultInstanceUrl;
    await onConnect(accountName.trim(), token.trim(), resolvedUrl);
  };

  return (
    <div className="min-h-screen w-full bg-[#171c26] text-white flex flex-col justify-between px-8 sm:px-12 md:px-20 lg:px-28 py-8 md:py-10 select-none">
      {/* Top Header */}
      <div className="w-full flex items-center justify-between pb-6">
        <div className="flex items-center gap-3">
          <span className="text-2xl font-bold tracking-tight text-white">Bankai</span>
          <div className="w-8 h-8 rounded-lg bg-[#1f2430] border border-[#2b3245] flex items-center justify-center">
            <BankaiLogo className="w-5 h-5 text-[#598cf2]" />
          </div>
          <span className="text-xs font-semibold tracking-wider uppercase text-[#878fa1] ml-1">
            SETUP / ACCOUNT ACCESS
          </span>
        </div>

        <span className="text-sm font-medium text-[#878fa1]">Step 2 of 4</span>
      </div>

      {/* Main Centered Form Card */}
      <div className="w-full max-w-lg mx-auto my-auto">
        <div className="bg-[#1f2430] border border-[#2b3245] rounded-2xl p-8 sm:p-9 shadow-2xl">
          <h1 className="text-2xl sm:text-3xl font-bold text-white mb-3">
            Use an access token
          </h1>

          {/* Provider Identifier */}
          <div className="flex items-center gap-2.5 mb-3">
            {renderProviderIcon()}
            <span className="text-base font-semibold text-white">
              {getProviderName()}
            </span>
          </div>

          <div className="text-xs sm:text-sm text-[#a0a8b9] leading-relaxed mb-6">
            <p>Use a token with access only to the repositories you need.</p>
            <p>You can revoke it at any time with your provider.</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Account email or username */}
            <div>
              <label className="block text-xs font-semibold text-[#878fa1] mb-2">
                Account email or username
              </label>
              <input
                type="text"
                value={accountName}
                onChange={(e) => {
                  setAccountName(e.target.value);
                  if (errorMessage) setErrorMessage(null);
                  if (serverError) onClearError?.();
                }}
                placeholder="Enter your account email or username"
                className={`w-full px-4 py-3 rounded-xl bg-[#14171f] text-white text-base focus:outline-none transition-colors ${
                  isAccountEmpty
                    ? 'border border-red-600/70 focus:border-red-500'
                    : 'border border-[#2b3245] focus:border-[#598cf2]'
                }`}
              />
            </div>

            {/* Optional Instance URL for GitLab & Forgejo/Gitea */}
            {(provider === 'gitlab' || provider === 'forgejo') && (
              <div>
                <label className="block text-xs font-semibold text-[#878fa1] mb-2 flex items-center gap-1.5">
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
                  className="w-full px-4 py-3 rounded-xl bg-[#14171f] border border-[#2b3245] text-white text-base font-mono focus:outline-none focus:border-[#598cf2]"
                />
              </div>
            )}

            {/* Personal access token */}
            <div>
              <label className="block text-xs font-semibold text-[#878fa1] mb-2">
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
                  className={`w-full pl-4 pr-12 py-3 rounded-xl bg-[#14171f] text-white text-base font-mono focus:outline-none transition-colors ${
                    isTokenEmpty || serverError
                      ? 'border border-red-600/70 focus:border-red-500'
                      : 'border border-[#2b3245] focus:border-[#598cf2]'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowToken(!showToken)}
                  className="absolute right-3.5 p-1 text-[#878fa1] hover:text-white transition-colors cursor-pointer"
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
                <span>Enter your account name and access token to continue.</span>
              </div>
            )}

            {/* Inline API / Token Verification Error Notice */}
            {serverError && !(hasAttemptedSubmit && isFormIncomplete) && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-950/40 border border-rose-800/60 flex items-start gap-2.5 text-rose-300 text-xs sm:text-sm"
              >
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                <span>{serverError}</span>
              </div>
            )}

            <p className="text-xs text-[#878fa1] pt-1">
              Your token stays encrypted on this device.
            </p>

            {/* Primary Action Button */}
            <div className="pt-2">
              <button
                type="submit"
                disabled={isValidating || (hasAttemptedSubmit && isFormIncomplete)}
                className={`w-full py-3.5 px-6 rounded-xl font-semibold text-sm transition-all shadow-md flex items-center justify-center gap-2 ${
                  hasAttemptedSubmit && isFormIncomplete
                    ? 'bg-[#242b3a] text-[#878fa1] cursor-not-allowed'
                    : 'bg-[#4b7beb] hover:bg-[#3d6bd6] text-white active:scale-[0.99] cursor-pointer'
                }`}
              >
                {isValidating && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {isValidating
                    ? 'Validating token...'
                    : hasAttemptedSubmit && isFormIncomplete
                    ? 'Complete both fields to connect'
                    : 'Connect account'}
                </span>
              </button>
            </div>

            {/* Secondary Buttons Row */}
            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                type="button"
                onClick={onCancel}
                className="w-full py-3 px-4 rounded-xl bg-[#1c2230] hover:bg-[#232b3d] border border-[#2b3548] text-white font-medium text-sm transition-colors cursor-pointer text-center"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={onSwitchToOAuth}
                className="w-full py-3 px-4 rounded-xl bg-[#1c2230] hover:bg-[#232b3d] border border-[#2b3548] text-white font-medium text-sm transition-colors cursor-pointer text-center"
              >
                Use OAuth instead
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Bottom Subtitle Caption */}
      <div className="w-full text-center text-xs text-[#878fa1] pt-6">
        Token entry and validation are stored securely locally.
      </div>
    </div>
  );
};
