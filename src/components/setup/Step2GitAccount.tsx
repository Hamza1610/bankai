import React, { useState } from 'react';
import {
  Check,
  Lock,
  Shield,
} from 'lucide-react';
import {
  GitForgeType,
  GitAccountProfile,
  getGitForgeClient,
} from '@/features/git-providers';
import {
  BankaiLogo,
  GitHubIcon,
  GitLabIcon,
  ForgejoIcon,
} from '@/components/common/BrandIcons';
import { ReviewAccessModal } from './git-auth/ReviewAccessModal';
import { ConnectedSuccessCard } from './git-auth/ConnectedSuccessCard';
import { ConnectionFailedCard } from './git-auth/ConnectionFailedCard';
import { AccessTokenModal } from './git-auth/AccessTokenModal';

export type AuthScreenState = 'select' | 'review' | 'connected' | 'failed' | 'token';

interface Step2Props {
  onNext: () => void;
  onBack: () => void;
  onAccountConnected?: (account: GitAccountProfile) => void;
  providerBaseUrls?: Partial<Record<GitForgeType, string>>;
}

export const Step2GitAccount: React.FC<Step2Props> = ({
  onNext,
  onBack,
  onAccountConnected,
  providerBaseUrls,
}) => {
  const [selectedProvider, setSelectedProvider] = useState<GitForgeType>('github');
  const [authScreen, setAuthScreen] = useState<AuthScreenState>('select');
  const [lastAuthMethod, setLastAuthMethod] = useState<'pat' | 'oauth'>('pat');
  const [instanceUrl, setInstanceUrl] = useState(providerBaseUrls?.github || '');
  const [isValidating, setIsValidating] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [connectedAccount, setConnectedAccount] = useState<GitAccountProfile | null>(null);

  const providers: { id: GitForgeType; name: string; domain: string }[] = [
    { id: 'github', name: 'GitHub', domain: 'github.com' },
    { id: 'gitlab', name: 'GitLab', domain: 'gitlab.com' },
    { id: 'forgejo', name: 'Forgejo', domain: 'forgejo.org' },
  ];

  const client = getGitForgeClient(selectedProvider);

  const handleProviderSelect = (id: GitForgeType) => {
    setSelectedProvider(id);
    setValidationError(null);
    setInstanceUrl(
      providerBaseUrls?.[id] ||
        (id === 'forgejo' ? 'https://codeberg.org' : id === 'gitlab' ? 'https://gitlab.com' : '')
    );
  };

  const getProviderName = () => {
    if (selectedProvider === 'github') return 'GitHub';
    if (selectedProvider === 'gitlab') return 'GitLab';
    return 'Forgejo';
  };

  const handleStartOAuth = () => {
    setLastAuthMethod('oauth');
    setValidationError(
      `Browser OAuth for ${getProviderName()} requires a registered OAuth App Client ID and native callback listener. Use a personal access token instead.`
    );
    setAuthScreen('failed');
  };

  const handleTokenConnect = async (accountName: string, token: string, activeUrl?: string) => {
    setLastAuthMethod('pat');
    setIsValidating(true);
    setValidationError(null);

    try {
      const targetUrl =
        activeUrl ||
        instanceUrl.trim() ||
        providerBaseUrls?.[selectedProvider] ||
        client.defaultInstanceUrl;
      const result = await client.validateToken(token, targetUrl);

      if (result.isValid) {
        const account: GitAccountProfile = {
          id: `${selectedProvider}_${result.profile.username}`,
          provider: selectedProvider,
          authMethod: 'pat',
          instanceUrl: targetUrl,
          username: result.profile.username,
          displayName: result.profile.displayName || accountName || result.profile.username,
          email: result.profile.email,
          avatarUrl: result.profile.avatarUrl,
          token: token.trim(),
          scopes: result.profile.scopes,
          connectedAt: new Date().toISOString(),
        };
        setConnectedAccount(account);
        onAccountConnected?.(account);
        setAuthScreen('connected');
      } else {
        // Stay on AccessTokenModal and display the validation error inline before connecting
        setValidationError(result.error.message);
      }
    } catch (err: any) {
      setValidationError(err.message || 'Failed to validate token.');
    } finally {
      setIsValidating(false);
    }
  };

  const handleDisconnect = () => {
    setConnectedAccount(null);
    setValidationError(null);
    setAuthScreen('select');
  };

  const renderProviderIcon = (id: GitForgeType, size: 'sm' | 'lg' = 'sm') => {
    if (id === 'github') {
      return (
        <div
          className={`${
            size === 'lg' ? 'w-12 h-12' : 'w-9 h-9'
          } rounded-full bg-white/10 flex items-center justify-center text-text-primary`}
        >
          <GitHubIcon className={size === 'lg' ? 'w-7 h-7' : 'w-5 h-5'} />
        </div>
      );
    }
    if (id === 'gitlab') {
      return (
        <div
          className={`${
            size === 'lg' ? 'w-12 h-12' : 'w-9 h-9'
          } rounded-xl bg-[#241c1c] flex items-center justify-center`}
        >
          <GitLabIcon className={size === 'lg' ? 'w-8 h-8' : 'w-6 h-6'} />
        </div>
      );
    }
    return (
      <div
        className={`${
          size === 'lg' ? 'w-12 h-12' : 'w-9 h-9'
        } rounded-xl bg-[#2b1f1a] flex items-center justify-center`}
      >
        <ForgejoIcon className={size === 'lg' ? 'w-8 h-8' : 'w-6 h-6'} />
      </div>
    );
  };

  // Sub-Flow Screen 1: Review Access Modal
  if (authScreen === 'review') {
    return (
      <ReviewAccessModal
        provider={selectedProvider}
        onAuthorize={handleStartOAuth}
        onCancel={() => setAuthScreen('select')}
      />
    );
  }

  // Sub-Flow Screen 2: Connected Success State
  if (authScreen === 'connected') {
    return (
      <ConnectedSuccessCard
        provider={selectedProvider}
        username={connectedAccount?.username}
        onContinue={onNext}
        onDisconnect={handleDisconnect}
      />
    );
  }

  // Sub-Flow Screen 3: Connection Not Completed (Failed / Canceled)
  if (authScreen === 'failed') {
    return (
      <ConnectionFailedCard
        errorMessage={validationError}
        retryLabel={lastAuthMethod === 'oauth' ? 'Use personal access token instead' : 'Try token again'}
        onRetry={() => {
          setValidationError(null);
          setAuthScreen('token');
        }}
        onChangeProvider={() => {
          setValidationError(null);
          setAuthScreen('select');
        }}
        onSkip={onNext}
      />
    );
  }

  // Sub-Flow Screens 4 & 5: Use an Access Token Modal
  if (authScreen === 'token') {
    return (
      <AccessTokenModal
        provider={selectedProvider}
        onConnect={handleTokenConnect}
        onCancel={() => {
          setValidationError(null);
          setAuthScreen('select');
        }}
        onSwitchToOAuth={() => {
          setValidationError(null);
          setAuthScreen('review');
        }}
        isValidating={isValidating}
        serverError={validationError}
        onClearError={() => setValidationError(null)}
        initialInstanceUrl={providerBaseUrls?.[selectedProvider]}
      />
    );
  }

  // Default Screen: 2-Column Provider Selector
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
            SETUP / GIT ACCOUNT
          </span>
        </div>

        <span className="text-sm font-medium text-text-muted">Step 2 of 4</span>
      </div>

      {/* Main Content Area */}
      <div className="w-full my-auto py-4">
        {/* Title Block */}
        <div className="mb-10">
          <h1 className="text-2xl sm:text-3xl lg:text-4xl font-bold text-text-primary tracking-tight mb-2">
            Connect a Git account
          </h1>
          <p className="text-base sm:text-lg text-text-secondary">
            Bring your repositories, issues, and pull requests into your workspace.
          </p>
        </div>

        {/* 2-Column Provider Layout */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-8 lg:gap-14 items-start">
          {/* Left Column: CHOOSE A PROVIDER */}
          <div className="md:col-span-5 lg:col-span-4 space-y-3">
            <p className="text-xs font-bold tracking-wider text-text-muted uppercase mb-3">
              CHOOSE A PROVIDER
            </p>

            <div className="space-y-3">
              {providers.map((p) => {
                const isSelected = selectedProvider === p.id;
                return (
                  <div
                    key={p.id}
                    onClick={() => handleProviderSelect(p.id)}
                    className={`p-4 rounded-xl border cursor-pointer transition-all flex items-center justify-between ${
                      isSelected
                        ? 'bg-[#2a406c] text-white border-[#4b7beb] shadow-md'
                        : 'bg-app-editor border-app-border hover:bg-app-elevated text-text-primary'
                    }`}
                  >
                    <div className="flex items-center gap-3.5">
                      {renderProviderIcon(p.id, 'sm')}
                      <div>
                        <p className="text-base font-semibold leading-tight">
                          {p.name}
                        </p>
                        <p className="text-xs text-text-muted mt-0.5">{p.domain}</p>
                      </div>
                    </div>

                    {isSelected && (
                      <Check className="w-5 h-5 text-[#598cf2]" />
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right Column: Active Provider Details & Actions */}
          <div className="md:col-span-7 lg:col-span-8 pl-0 md:pl-10 md:border-l md:border-app-border">
            <div>
              {/* Provider Header */}
              <div className="flex items-center gap-4 mb-5">
                <div className="w-14 h-14 rounded-xl bg-app-surface border border-app-border flex items-center justify-center shrink-0">
                  {renderProviderIcon(selectedProvider, 'lg')}
                </div>
                <div>
                  <h2 className="text-2xl sm:text-3xl font-bold text-text-primary">
                    {getProviderName()}
                  </h2>
                  <p className="text-sm text-text-muted mt-0.5">
                    Connect securely with your existing account.
                  </p>
                </div>
              </div>

              {/* Explanatory Paragraph */}
              <div className="text-base text-text-secondary leading-relaxed mb-8 max-w-xl">
                <p>Explore repositories, follow issues, and review pull requests.</p>
                <p>You stay in control of every public contribution.</p>
              </div>

              {/* Action Buttons */}
              <div className="space-y-4 max-w-xl">
                <button
                  type="button"
                  onClick={() => setAuthScreen('token')}
                  className="w-full py-3.5 px-6 rounded-xl bg-[#4b7beb] hover:bg-[#3d6bd6] text-white font-semibold text-sm transition-all shadow-md active:scale-[0.99] flex items-center justify-center gap-2 text-center cursor-pointer"
                >
                  <Lock className="w-4 h-4" />
                  <span>Use a personal access token instead</span>
                </button>

                <p className="text-xs text-text-muted">
                  Validates directly against {getProviderName()} API. No password is stored in Bankai.
                </p>

                <div className="pt-2">
                  <button
                    onClick={() => setAuthScreen('review')}
                    className="w-full py-3.5 px-6 rounded-xl bg-app-elevated hover:bg-app-elevated border border-app-border text-text-primary font-medium text-sm flex items-center justify-center transition-colors cursor-pointer"
                  >
                    Continue with {getProviderName()} (OAuth)
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Encrypted Notice Banner */}
        <div className="w-full p-4 rounded-xl bg-app-elevated/70 border border-[#262e3d] flex items-center gap-3.5 text-xs sm:text-sm text-text-muted mt-10">
          <Shield className="w-4 h-4 text-text-muted shrink-0" />
          <span>Credentials stay encrypted on this device. You can disconnect at any time in Settings.</span>
        </div>
      </div>

      {/* Footer Navigation Bar */}
      <div className="w-full pt-6">
        <div className="flex items-center justify-between mb-8">
          <button
            onClick={onBack}
            className="px-6 py-2.5 rounded-xl bg-app-elevated hover:bg-app-elevated border border-app-border text-text-primary text-sm font-medium transition-colors cursor-pointer"
          >
            Back
          </button>

          <button
            onClick={onNext}
            className="px-6 py-2.5 rounded-xl bg-app-elevated hover:bg-app-elevated border border-app-border text-text-primary text-sm font-medium transition-colors cursor-pointer"
          >
            Skip for now
          </button>
        </div>

        {/* 4-Step Indicator */}
        <div className="flex items-center gap-10 sm:gap-14 border-t border-app-border pt-6">
          <div className="flex items-center gap-3">
            <div className="w-6 h-6 rounded-full bg-app-elevated text-[#598cf2] flex items-center justify-center text-xs font-bold">
              ✓
            </div>
            <span className="text-sm font-medium text-text-muted">Welcome</span>
          </div>

          <div className="flex items-center gap-3">
            <div className="w-6 h-6 rounded-full bg-[#598cf2] text-white flex items-center justify-center text-xs font-bold shadow-sm">
              2
            </div>
            <span className="text-sm font-semibold text-text-primary">Git account</span>
          </div>

          <div className="flex items-center gap-3">
            <div className="w-6 h-6 rounded-full bg-app-elevated text-text-muted flex items-center justify-center text-xs font-medium">
              3
            </div>
            <span className="text-sm font-medium text-text-muted">AI provider</span>
          </div>

          <div className="flex items-center gap-3">
            <div className="w-6 h-6 rounded-full bg-app-elevated text-text-muted flex items-center justify-center text-xs font-medium">
              4
            </div>
            <span className="text-sm font-medium text-text-muted">Workspace</span>
          </div>
        </div>
      </div>
      </div>
    </div>
  );
};
