import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Key,
  Lock,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Globe,
  User,
} from 'lucide-react';
import {
  GitForgeType,
  GitAccountProfile,
  getGitForgeClient,
} from '@/features/git-providers';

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

  return (
    <div className="min-h-screen w-full bg-[#171c26] text-white flex flex-col justify-between px-8 sm:px-12 md:px-20 lg:px-28 py-8 md:py-10 select-none">
      {/* Top Header */}
      <div className="w-full flex items-center justify-between pb-6 border-b border-[#222938]">
        <div className="flex items-center gap-3">
          <span className="text-xs font-bold tracking-widest text-[#598cf2] uppercase">
            OSCE SETUP / GIT ACCOUNT
          </span>
          <span className="text-xs text-[#878fa1]">Step 2 of 4</span>
        </div>

        <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#1f2430] border border-[#2b3245] text-xs text-[#878fa1]">
          <Lock className="w-3.5 h-3.5 text-[#878fa1]" />
          <span>Local-first by design</span>
        </div>
      </div>

      {/* Main 2-Column Section */}
      <div className="w-full my-auto py-8">
        <div className="mb-8">
          <h1 className="text-3xl sm:text-4xl font-bold text-white tracking-tight mb-2">
            Connect a Git account
          </h1>
          <p className="text-base text-[#a0a8b9]">
            Bring your repositories, issues, and pull requests into your workspace.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
          {/* Left Column: Active Provider Details & Authentication Form */}
          <div className="lg:col-span-8 bg-[#1f2430] border border-[#2b3245] rounded-2xl p-8 shadow-xl">
            {!useToken ? (
              <div>
                <h2 className="text-2xl font-bold text-white mb-2">
                  {getProviderName()}
                </h2>
                <p className="text-base text-[#d1d5db] font-medium mb-3">
                  Connect securely with your existing account.
                </p>
                <p className="text-sm sm:text-base text-[#a0a8b9] leading-relaxed mb-8 max-w-xl">
                  Explore repositories, follow issues, and review pull requests. You stay in control of every public contribution.
                </p>

                <div className="space-y-4">
                  <button
                    onClick={onNext}
                    className="inline-flex items-center justify-center gap-2.5 px-8 py-3.5 rounded-xl bg-[#4b7beb] hover:bg-[#3d6bd6] text-white font-semibold text-sm transition-all shadow-md active:scale-95"
                  >
                    <span>Continue with {getProviderName()}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  <p className="text-xs text-[#878fa1]">
                    You will review access permissions before connecting. No password is stored in OSCE.
                  </p>

                  <div className="pt-2">
                    <button
                      onClick={() => {
                        setUseToken(true);
                        setValidationError(null);
                      }}
                      className="text-xs font-medium text-[#598cf2] hover:underline"
                    >
                      Use a personal access token instead
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <Key className="w-5 h-5 text-[#598cf2]" />
                  <h2 className="text-2xl font-bold text-white">
                    Personal access token for {getProviderName()}
                  </h2>
                </div>
                <p className="text-sm text-[#a0a8b9] mb-6">
                  Keys are stored encrypted locally on this device via Stronghold.
                </p>

                {validationError && (
                  <div className="mb-6 p-4 rounded-xl bg-red-950/40 border border-red-800/60 flex items-start gap-3 text-red-200 text-sm">
                    <AlertCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold text-red-100">Connection Failed</p>
                      <p className="text-xs text-red-300 mt-0.5">{validationError}</p>
                    </div>
                  </div>
                )}

                {connectedAccount ? (
                  <div className="mb-6 p-5 rounded-xl bg-emerald-950/40 border border-emerald-800/60 flex items-center justify-between">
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
                  <div className="space-y-5 mb-6">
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
                          className="absolute right-3.5 p-1 text-[#878fa1] hover:text-white transition-colors"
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

                {/* Actions */}
                <div className="flex items-center gap-4">
                  {!connectedAccount ? (
                    <button
                      type="button"
                      onClick={handleValidateToken}
                      disabled={isValidating}
                      className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[#4b7beb] hover:bg-[#3d6bd6] text-white font-semibold text-sm transition-all shadow-md disabled:opacity-50"
                    >
                      {isValidating && <Loader2 className="w-4 h-4 animate-spin" />}
                      <span>{isValidating ? 'Verifying...' : 'Verify and Connect'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onNext}
                      className="inline-flex items-center gap-2 px-8 py-2.5 rounded-xl bg-[#4b7beb] hover:bg-[#3d6bd6] text-white font-semibold text-sm transition-all shadow-md"
                    >
                      <span>Continue</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setUseToken(false);
                      setConnectedAccount(null);
                      setValidationError(null);
                    }}
                    className="text-xs text-[#878fa1] hover:text-white"
                  >
                    Back to OAuth
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Right Column: CHOOSE A PROVIDER selector */}
          <div className="lg:col-span-4">
            <p className="text-xs font-bold tracking-widest text-[#878fa1] uppercase mb-3">
              CHOOSE A PROVIDER
            </p>
            <div className="space-y-3">
              {providers.map((p) => {
                const isSelected = selectedProvider === p.id;
                return (
                  <div
                    key={p.id}
                    onClick={() => handleProviderSelect(p.id)}
                    className={`p-4 rounded-xl border cursor-pointer transition-all ${
                      isSelected
                        ? 'bg-[#1f2430] border-[#598cf2] shadow-md'
                        : 'bg-[#1f2430]/60 border-[#2b3245] hover:border-[#3a445d]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold text-white">{p.name}</span>
                      {isSelected && (
                        <div className="w-2 h-2 rounded-full bg-[#598cf2]" />
                      )}
                    </div>
                    <span className="text-xs text-[#878fa1]">{p.domain}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Footer & Step Indicator */}
      <div className="w-full pt-6 border-t border-[#222938]">
        <div className="flex items-center justify-between mb-6">
          <button
            onClick={onBack}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1f2430] border border-[#2b3245] text-sm text-[#a0a8b9] hover:text-white hover:border-[#3a445d] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>

          <button
            onClick={onNext}
            className="text-xs font-medium text-[#878fa1] hover:text-white transition-colors"
          >
            Skip for now
          </button>
        </div>

        {/* 4 Steps */}
        <div className="flex items-center gap-12 sm:gap-16">
          <div className="flex items-center gap-3">
            <div className="w-6 h-6 rounded-full bg-[#252b3a] text-[#598cf2] flex items-center justify-center text-xs font-bold">
              ✓
            </div>
            <span className="text-sm text-[#878fa1]">Welcome</span>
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
            <span className="text-sm text-[#878fa1]">AI provider</span>
          </div>

          <div className="flex items-center gap-3">
            <div className="w-6 h-6 rounded-full bg-[#252b3a] text-[#878fa1] flex items-center justify-center text-xs font-medium">
              4
            </div>
            <span className="text-sm text-[#878fa1]">Workspace</span>
          </div>
        </div>
      </div>
    </div>
  );
};
