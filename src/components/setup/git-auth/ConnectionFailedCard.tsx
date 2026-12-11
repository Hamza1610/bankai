import React from 'react';
import { X } from 'lucide-react';
import { BankaiLogo } from '@/components/common/BrandIcons';

interface ConnectionFailedCardProps {
  onRetry: () => void;
  onChangeProvider: () => void;
  onSkip: () => void;
  errorMessage?: string | null;
  retryLabel?: string;
}

export const ConnectionFailedCard: React.FC<ConnectionFailedCardProps> = ({
  onRetry,
  onChangeProvider,
  onSkip,
  errorMessage,
  retryLabel = 'Try authorization again',
}) => {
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

      {/* Main Centered Failed Card */}
      <div className="w-full max-w-lg mx-auto my-auto">
        <div className="bg-app-surface border border-app-border rounded-2xl p-8 sm:p-9 shadow-2xl">
          {/* Amber Warning Close Badge */}
          <div className="w-12 h-12 rounded-full bg-amber-950/40 border border-amber-800/60 flex items-center justify-center text-amber-400 mb-6">
            <X className="w-6 h-6 stroke-[2.5]" />
          </div>

          <h1 className="text-2xl sm:text-3xl font-bold text-text-primary mb-2">
            Connection not completed
          </h1>

          <p className="text-sm sm:text-base text-text-secondary mb-6 leading-relaxed">
            {errorMessage ||
              'No account access was granted. You can try again, choose another provider, or continue without connecting.'}
          </p>

          {/* Safety Notice Box */}
          <div className="bg-app-editor border border-app-border rounded-xl p-4 text-xs sm:text-sm text-text-muted mb-8">
            Your local projects and settings have not changed.
          </div>

          {/* Action Buttons */}
          <div className="space-y-3">
            <button
              onClick={onRetry}
              className="w-full py-3.5 px-6 rounded-xl bg-[#4b7beb] hover:bg-[#3d6bd6] text-white font-semibold text-sm transition-all shadow-md active:scale-[0.99] cursor-pointer"
            >
              {retryLabel}
            </button>

            <button
              onClick={onChangeProvider}
              className="w-full py-3.5 px-6 rounded-xl bg-app-elevated hover:bg-app-elevated border border-app-border text-text-primary font-medium text-sm transition-colors cursor-pointer"
            >
              Choose another provider
            </button>
          </div>

          <div className="text-center pt-5">
            <button
              onClick={onSkip}
              className="text-xs sm:text-sm text-text-muted hover:text-text-primary transition-colors cursor-pointer"
            >
              Skip for now
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Subtitle Caption */}
      <div className="w-full text-center text-xs text-text-muted pt-6">
        You can always connect or change accounts later in Settings.
      </div>
      </div>
    </div>
  );
};
