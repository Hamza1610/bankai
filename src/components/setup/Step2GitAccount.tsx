import React, { useState } from 'react';
import {
  Check,
  Lock,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Globe,
  User,
  Shield,
} from 'lucide-react';
import {
  GitForgeType,
  GitAccountProfile,
  getGitForgeClient,
} from '@/features/git-providers';
import {
  OsceLogo,
  GitHubIcon,
  GitLabIcon,
  ForgejoIcon,
} from '@/components/common/BrandIcons';

interface Step2Props {
  onNext: () => void;
  onBack: () => void;
  onAccountConnected?: (account: GitAccountProfile) => void;
}

export const Step2GitAccount: React.FC<Step2Props> = ({
  onNext,
  onBack,
  onAccountConnected,
}) => {
  const [selectedProvider, setSelectedProvider] = useState<GitForgeType>('github');
  const [useToken, setUseToken] = useState(false);
  const [patToken, setPatToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [instanceUrl, setInstanceUrl] = useState('');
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
    setConnectedAccount(null);
    setInstanceUrl(id === 'forgejo' ? 'https://codeberg.org' : id === 'gitlab' ? 'https://gitlab.com' : '');
  };

  const handleValidateToken = async () => {
    if (!patToken.trim()) {
      setValidationError('Please enter a personal access token.');
      return;
    }

    setIsValidating(true);
    setValidationError(null);

    try {
      const activeUrl = instanceUrl.trim() || client.defaultInstanceUrl;
      const result = await client.validateToken(patToken, activeUrl);

      if (result.isValid) {
        const account: GitAccountProfile = {
          id: `${selectedProvider}_${result.profile.username}`,
          provider: selectedProvider,
          authMethod: 'pat',
          instanceUrl: activeUrl,
          username: result.profile.username,
          displayName: result.profile.displayName,
          email: result.profile.email,
          avatarUrl: result.profile.avatarUrl,
          token: patToken.trim(),
          scopes: result.profile.scopes,
          connectedAt: new Date().toISOString(),
        };
        setConnectedAccount(account);
        onAccountConnected?.(account);
      } else {
        setValidationError(result.error.message);
        setConnectedAccount(null);
      }
    } catch (err: any) {
      setValidationError(err.message || 'Failed to validate token.');
      setConnectedAccount(null);
    } finally {
      setIsValidating(false);
    }
  };

  const getProviderName = () => {
    if (selectedProvider === 'github') return 'GitHub';
    if (selectedProvider === 'gitlab') return 'GitLab';
    return 'Forgejo';
  };

  const renderProviderIcon = (id: GitForgeType, size: 'sm' | 'lg' = 'sm') => {
    if (id === 'github') {
      return (
        <div
          className={`${
            size === 'lg' ? 'w-12 h-12' : 'w-9 h-9'
          } rounded-full bg-white/10 flex items-center justify-center text-white`}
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

  return (
    <div className="min-h-screen w-full bg-[#171c26] text-white flex flex-col justify-between px-8 sm:px-12 md:px-20 lg:px-28 py-8 md:py-10 select-none">
      {/* Top Header */}
      <div className="w-full flex items-center justify-between pb-6">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-[#1f2430] border border-[#2b3245] flex items-center justify-center">
            <OsceLogo className="w-5 h-5 text-[#598cf2]" />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xl font-bold tracking-tight text-white">OSCE</span>
            <span className="text-xs font-semibold tracking-wider uppercase text-[#878fa1] ml-2">
              SETUP / GIT ACCOUNT
            </span>
          </div>
        </div>

        <span className="text-sm font-medium text-[#878fa1]">Step 2 of 4</span>
      </div>

      {/* Main Content Area */}
      <div className="w-full my-auto py-4">
        {/* Title Block */}
        <div className="mb-10">
          <h1 className="text-3xl sm:text-4xl lg:text-[40px] font-bold text-white tracking-tight mb-2">
            Connect a Git account
          </h1>
          <p className="text-base sm:text-lg text-[#a0a8b9]">
            Bring your repositories, issues, and pull requests into your workspace.
          </p>
        </div>

        {/* 2-Column Provider Layout */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-8 lg:gap-14 items-start">
          {/* Left Column: CHOOSE A PROVIDER */}
          <div className="md:col-span-5 lg:col-span-4 space-y-3">
            <p className="text-xs font-bold tracking-wider text-[#878fa1] uppercase mb-3">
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
                        ? 'bg-[#1c2333] border-[#4066b3] shadow-md'
                        : 'bg-[#161b26] border-[#262e3d] hover:bg-[#1a2130] hover:border-[#333d50]'
                    }`}
                  >
                    <div className="flex items-center gap-3.5">
                      {renderProviderIcon(p.id, 'sm')}
                      <div>
                        <p className="text-base font-semibold text-white leading-tight">
                          {p.name}
                        </p>
                        <p className="text-xs text-[#878fa1] mt-0.5">{p.domain}</p>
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
          <div className="md:col-span-7 lg:col-span-8 pl-0 md:pl-10 md:border-l md:border-[#222938]">
            {!useToken ? (
              <div>
                {/* Provider Header */}
                <div className="flex items-center gap-4 mb-5">
                  <div className="w-14 h-14 rounded-xl bg-[#1f2430] border border-[#2b3245] flex items-center justify-center shrink-0">
                    {renderProviderIcon(selectedProvider, 'lg')}
                  </div>
                  <div>
                    <h2 className="text-2xl sm:text-3xl font-bold text-white">
                      {getProviderName()}
                    </h2>
                    <p className="text-sm text-[#878fa1] mt-0.5">
                      Connect securely with your existing account.
                    </p>
                  </div>
                </div>

                {/* Explanatory Paragraph */}
                <div className="text-base text-[#a0a8b9] leading-relaxed mb-8 max-w-xl">
                  <p>Explore repositories, follow issues, and review pull requests.</p>
                  <p>You stay in control of every public contribution.</p>
                </div>

                {/* Action Buttons */}
                <div className="space-y-4 max-w-xl">
                  <button
                    onClick={onNext}
                    className="w-full py-3.5 px-6 rounded-xl bg-[#4b7beb] hover:bg-[#3d6bd6] text-white font-semibold text-sm transition-all shadow-md active:scale-[0.99] flex items-center justify-center text-center"
                  >
                    Continue with {getProviderName()}
                  </button>

                  <p className="text-xs text-[#878fa1]">
                    You'll review access before connecting. No password is stored in OSCE.
                  </p>

                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setUseToken(true);
                        setValidationError(null);
                      }}
                      className="w-full py-3.5 px-6 rounded-xl bg-[#1c2230] hover:bg-[#232b3d] border border-[#2b3548] text-white font-medium text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <span>Use a personal access token instead</span>
                      <Lock className="w-4 h-4 text-[#878fa1]" />
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div>
                <div className="flex items-center gap-3 mb-2">
                  <div className="w-10 h-10 rounded-xl bg-[#1f2430] border border-[#2b3245] flex items-center justify-center shrink-0">
                    {renderProviderIcon(selectedProvider, 'sm')}
                  </div>
                  <div>
                    <h2 className="text-xl sm:text-2xl font-bold text-white">
                      Personal access token for {getProviderName()}
                    </h2>
                    <p className="text-xs sm:text-sm text-[#878fa1]">
                      Keys are stored encrypted locally on this device via Stronghold.
                    </p>
                  </div>
                </div>

                {validationError && (
                  <div className="my-5 p-4 rounded-xl bg-red-950/40 border border-red-800/60 flex items-start gap-3 text-red-200 text-sm">
                    <AlertCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold text-red-100">Connection Failed</p>
                      <p className="text-xs text-red-300 mt-0.5">{validationError}</p>
                    </div>
                  </div>
                )}

                {connectedAccount ? (
                  <div className="my-6 p-5 rounded-xl bg-emerald-950/40 border border-emerald-800/60 flex items-center justify-between max-w-xl">
                    <div className="flex items-center gap-3.5">
                      <div className="w-10 h-10 rounded-full bg-emerald-900/60 border border-emerald-700/60 flex items-center justify-center text-emerald-400">
                        {connectedAccount.avatarUrl ? (
                          <img
                            src={connectedAccount.avatarUrl}
                            alt={connectedAccount.username}
                            className="w-full h-full rounded-full"
                          />
                        ) : (
                          <User className="w-5 h-5" />
                        )}
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-bold text-white">
                            {connectedAccount.displayName || connectedAccount.username}
                          </p>
                          <span className="text-xs text-emerald-400 font-mono">
                            @{connectedAccount.username}
                          </span>
                        </div>
                        <p className="text-xs text-[#878fa1] mt-0.5">
                          Scopes verified: {connectedAccount.scopes.join(', ')}
                        </p>
                      </div>
                    </div>
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-emerald-400 bg-emerald-900/40 px-3 py-1.5 rounded-full border border-emerald-700/50">
                      <CheckCircle2 className="w-4 h-4" />
                      Verified
                    </span>
                  </div>
                ) : (
                  <div className="space-y-5 my-6 max-w-xl">
                    {/* Optional Instance URL for GitLab & Forgejo */}
                    {(selectedProvider === 'gitlab' || selectedProvider === 'forgejo') && (
                      <div>
                        <label className="block text-xs font-semibold uppercase tracking-wider text-[#878fa1] mb-2 flex items-center gap-1.5">
                          <Globe className="w-3.5 h-3.5" />
                          <span>Instance URL</span>
                        </label>
                        <input
                          type="text"
                          value={instanceUrl}
                          onChange={(e) => setInstanceUrl(e.target.value)}
                          placeholder={client.defaultInstanceUrl}
                          className="w-full px-4 py-3 rounded-xl bg-[#14171f] border border-[#2b3245] text-white text-sm font-mono focus:outline-none focus:border-[#598cf2]"
                        />
                        <p className="text-xs text-[#878fa1] mt-1.5">
                          Leave default for public cloud or enter your self-hosted server address.
                        </p>
                      </div>
                    )}

                    {/* Personal Access Token Input */}
                    <div>
                      <label className="block text-xs font-semibold uppercase tracking-wider text-[#878fa1] mb-2">
                        Personal Access Token
                      </label>
                      <div className="relative flex items-center">
                        <input
                          type={showToken ? 'text' : 'password'}
                          placeholder={`Paste your ${getProviderName()} access token`}
                          value={patToken}
                          onChange={(e) => {
                            setPatToken(e.target.value);
                            setValidationError(null);
                          }}
                          className="w-full pl-4 pr-12 py-3 rounded-xl bg-[#14171f] border border-[#2b3245] text-white text-sm font-mono focus:outline-none focus:border-[#598cf2]"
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
                      <p className="text-xs text-[#878fa1] mt-1.5">
                        Required permissions:{' '}
                        <span className="font-mono text-[#d1d5db]">
                          {client.getRequiredScopes().join(', ')}
                        </span>
                      </p>
                    </div>
                  </div>
                )}

                {/* Token Actions */}
                <div className="flex items-center gap-4 pt-2">
                  {!connectedAccount ? (
                    <button
                      type="button"
                      onClick={handleValidateToken}
                      disabled={isValidating}
                      className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#4b7beb] hover:bg-[#3d6bd6] text-white font-semibold text-sm transition-all shadow-md disabled:opacity-50 cursor-pointer"
                    >
                      {isValidating && <Loader2 className="w-4 h-4 animate-spin" />}
                      <span>{isValidating ? 'Verifying...' : 'Verify and Connect'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onNext}
                      className="inline-flex items-center gap-2 px-8 py-3 rounded-xl bg-[#4b7beb] hover:bg-[#3d6bd6] text-white font-semibold text-sm transition-all shadow-md cursor-pointer"
                    >
                      <span>Continue</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setUseToken(false);
                      setConnectedAccount(null);
                      setValidationError(null);
                    }}
                    className="text-xs text-[#878fa1] hover:text-white cursor-pointer px-3 py-2"
                  >
                    Back to OAuth
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Bottom Encrypted Notice Banner */}
        <div className="w-full p-4 rounded-xl bg-[#1c2230]/70 border border-[#262e3d] flex items-center gap-3.5 text-xs sm:text-sm text-[#878fa1] mt-10">
          <Shield className="w-4 h-4 text-[#878fa1] shrink-0" />
          <span>Credentials stay encrypted on this device. You can disconnect at any time in Settings.</span>
        </div>
      </div>

      {/* Footer Navigation Bar */}
      <div className="w-full pt-6">
        <div className="flex items-center justify-between mb-8">
          <button
            onClick={onBack}
            className="px-6 py-2.5 rounded-xl bg-[#1c2230] hover:bg-[#232b3d] border border-[#2b3548] text-white text-sm font-medium transition-colors cursor-pointer"
          >
            Back
          </button>

          <button
            onClick={onNext}
            className="px-6 py-2.5 rounded-xl bg-[#1c2230] hover:bg-[#232b3d] border border-[#2b3548] text-white text-sm font-medium transition-colors cursor-pointer"
          >
            Skip for now
          </button>
        </div>

        {/* 4-Step Indicator */}
        <div className="flex items-center gap-10 sm:gap-14 border-t border-[#222938] pt-6">
          <div className="flex items-center gap-3">
            <div className="w-6 h-6 rounded-full bg-[#252b3a] text-[#598cf2] flex items-center justify-center text-xs font-bold">
              ✓
            </div>
            <span className="text-sm font-medium text-[#878fa1]">Welcome</span>
          </div>

          <div className="flex items-center gap-3">
            <div className="w-6 h-6 rounded-full bg-[#598cf2] text-white flex items-center justify-center text-xs font-bold shadow-sm">
              2
            </div>
            <span className="text-sm font-semibold text-white">Git account</span>
          </div>

          <div className="flex items-center gap-3">
            <div className="w-6 h-6 rounded-full bg-[#252b3a] text-[#878fa1] flex items-center justify-center text-xs font-medium">
              3
            </div>
            <span className="text-sm font-medium text-[#878fa1]">AI provider</span>
          </div>

          <div className="flex items-center gap-3">
            <div className="w-6 h-6 rounded-full bg-[#252b3a] text-[#878fa1] flex items-center justify-center text-xs font-medium">
              4
            </div>
            <span className="text-sm font-medium text-[#878fa1]">Workspace</span>
          </div>
        </div>
      </div>
    </div>
  );
};
