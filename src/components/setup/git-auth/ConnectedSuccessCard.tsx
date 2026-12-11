import React from 'react';
import { Check } from 'lucide-react';
import { GitForgeType } from '@/features/git-providers';
import {
  BankaiLogo,
  GitHubIcon,
  GitLabIcon,
  ForgejoIcon,
} from '@/components/common/BrandIcons';

interface ConnectedSuccessCardProps {
  provider: GitForgeType;
  username?: string;
  onContinue: () => void;
  onDisconnect: () => void;
}

export const ConnectedSuccessCard: React.FC<ConnectedSuccessCardProps> = ({
  provider,
  username,
  onContinue,
  onDisconnect,
}) => {
  const getProviderName = () => {
    if (provider === 'github') return 'GitHub';
    if (provider === 'gitlab') return 'GitLab';
    return 'Forgejo';
  };

  const renderProviderIcon = () => {
    if (provider === 'github') {
      return (
        <div className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-text-primary">
          <GitHubIcon className="w-5 h-5" />
        </div>
      );
    }
    if (provider === 'gitlab') {
      return (
        <div className="w-8 h-8 rounded-lg bg-[#241c1c] flex items-center justify-center">
          <GitLabIcon className="w-5 h-5" />
        </div>
      );
    }
    return (
      <div className="w-8 h-8 rounded-lg bg-[#2b1f1a] flex items-center justify-center">
        <ForgejoIcon className="w-5 h-5" />
      </div>
    );
  };

  return (
    <div className="h-screen w-full overflow-y-auto overflow-x-hidden bg-app-bg text-text-primary px-6 sm:px-10 md:px-14 lg:px-20 py-5 md:py-7 select-none">
      <div className="min-h-full w-full flex flex-col justify-between">
      {/* Top Header */}
      <div className="w-full flex items-center justify-between pb-6">
        <div className="flex items-center gap-3">
          <span className="text-2xl font-bold tracking-tight text-text-primary">Bankai</span>
          <div className="w-8 h-8 rounded-lg bg-app-surface border border-app-border flex items-center justify-center">
            <BankaiLogo className="w-5 h-5 text-[#598cf2]" />
          </div>
          <span className="text-xs font-semibold tracking-wider uppercase text-text-muted ml-1">
            SETUP / ACCOUNT ACCESS
          </span>
        </div>

        <span className="text-sm font-medium text-text-muted">Step 2 of 4</span>
      </div>

      {/* Main Centered Success Card */}
      <div className="w-full max-w-lg mx-auto my-auto">
        <div className="bg-app-surface border border-app-border rounded-2xl p-8 sm:p-9 shadow-2xl">
          {/* Green Check Badge */}
          <div className="w-12 h-12 rounded-full bg-emerald-950/60 border border-emerald-700/60 flex items-center justify-center text-emerald-400 mb-6">
            <Check className="w-6 h-6 stroke-[2.5]" />
          </div>

          <h1 className="text-2xl sm:text-3xl font-bold text-text-primary mb-2">
            {getProviderName()} is connected
          </h1>

          <p className="text-sm sm:text-base text-text-secondary mb-6 leading-relaxed">
            Your account is ready. Bring project context into Bankai and stay in control of every contribution.
          </p>

          {/* Connected Account Box */}
          <div className="bg-app-editor border border-app-border rounded-xl p-4 flex items-center justify-between mb-8">
            <div className="flex items-center gap-3.5">
              {renderProviderIcon()}
              <div>
                <p className="text-base font-semibold text-text-primary">
                  {getProviderName()}
                </p>
                {username && (
                  <p className="text-xs text-emerald-400 font-mono">@{username}</p>
                )}
              </div>
            </div>

            <span className="text-xs sm:text-sm font-medium text-emerald-400 bg-emerald-950/40 border border-emerald-800/60 px-3 py-1 rounded-full">
              Connected
            </span>
          </div>

          {/* Action Buttons */}
          <div className="space-y-3">
            <button
              onClick={onContinue}
              className="w-full py-3.5 px-6 rounded-xl bg-[#4b7beb] hover:bg-[#3d6bd6] text-white font-semibold text-sm transition-all shadow-md active:scale-[0.99] cursor-pointer"
            >
              Continue to AI provider
            </button>

            <button
              onClick={onDisconnect}
              className="w-full py-3.5 px-6 rounded-xl bg-app-elevated hover:bg-app-elevated border border-app-border text-text-primary font-medium text-sm transition-colors cursor-pointer"
            >
              Disconnect and go back
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Subtitle Caption */}
      <div className="w-full text-center text-xs text-text-muted pt-6">
        Connection credentials are encrypted locally on this device.
      </div>
      </div>
    </div>
  );
};
