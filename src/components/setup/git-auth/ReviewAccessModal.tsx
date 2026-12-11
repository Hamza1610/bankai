import React from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { GitForgeType } from '@/features/git-providers';
import {
  BankaiLogo,
  GitHubIcon,
  GitLabIcon,
  ForgejoIcon,
} from '@/components/common/BrandIcons';

interface ReviewAccessModalProps {
  provider: GitForgeType;
  onAuthorize: () => void;
  onCancel: () => void;
}

export const ReviewAccessModal: React.FC<ReviewAccessModalProps> = ({
  provider,
  onAuthorize,
  onCancel,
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

      {/* Main Centered Authorization Card */}
      <div className="w-full max-w-lg mx-auto my-auto">
        <div className="bg-app-surface border border-app-border rounded-2xl p-8 sm:p-9 shadow-2xl">
          {/* Logo Progression: Provider -> Bankai */}
          <div className="flex items-center gap-3.5 mb-6">
            {renderProviderIcon()}
            <ArrowRight className="w-4 h-4 text-text-muted" />
            <div className="w-8 h-8 rounded-lg bg-app-bg border border-app-border flex items-center justify-center">
              <BankaiLogo className="w-5 h-5 text-[#598cf2]" />
            </div>
          </div>

          <p className="text-xs font-bold tracking-wider uppercase text-text-muted mb-2">
            ACCOUNT AUTHORIZATION
          </p>

          <h1 className="text-2xl sm:text-3xl font-bold text-text-primary mb-2">
            Review {getProviderName()} access
          </h1>

          <p className="text-sm sm:text-base text-text-secondary mb-6">
            Bankai will connect to the account you choose with your provider.
          </p>

          <div className="border-t border-[#262e3d] pt-6 mb-6 space-y-5">
            {/* Permission 1 */}
            <div className="flex items-start gap-3">
              <div className="w-5 h-5 rounded-md bg-app-elevated flex items-center justify-center text-[#598cf2] shrink-0 mt-0.5">
                <Check className="w-3.5 h-3.5" />
              </div>
              <div>
                <p className="text-sm sm:text-base font-semibold text-text-primary">
                  Account identity
                </p>
                <p className="text-xs sm:text-sm text-text-muted mt-0.5">
                  Identify your account and show your profile.
                </p>
              </div>
            </div>

            {/* Permission 2 */}
            <div className="flex items-start gap-3">
              <div className="w-5 h-5 rounded-md bg-app-elevated flex items-center justify-center text-[#598cf2] shrink-0 mt-0.5">
                <Check className="w-3.5 h-3.5" />
              </div>
              <div>
                <p className="text-sm sm:text-base font-semibold text-text-primary">
                  Repositories, issues, and pull requests
                </p>
                <p className="text-xs sm:text-sm text-text-muted mt-0.5">
                  Browse project context from your connected account.
                </p>
              </div>
            </div>
          </div>

          <p className="text-xs text-text-muted mb-6">
            Nothing is published without your explicit action.
          </p>

          {/* Action Buttons */}
          <div className="space-y-3">
            <button
              onClick={onAuthorize}
              className="w-full py-3.5 px-6 rounded-xl bg-[#4b7beb] hover:bg-[#3d6bd6] text-white font-semibold text-sm transition-all shadow-md active:scale-[0.99] cursor-pointer"
            >
              Authorize {getProviderName()}
            </button>

            <button
              onClick={onCancel}
              className="w-full py-3.5 px-6 rounded-xl bg-app-elevated hover:bg-app-elevated border border-app-border text-text-primary font-medium text-sm transition-colors cursor-pointer"
            >
              Cancel authorization
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Subtitle Caption */}
      <div className="w-full text-center text-xs text-text-muted pt-6">
        Authorization preview · In the app, approval opens in your provider's browser.
      </div>
      </div>
    </div>
  );
};
