import React, { useState } from 'react';
import { ArrowLeft, Lock, CheckCircle2, Bot, Server, Cpu, Eye, EyeOff, Loader2 } from 'lucide-react';

interface Step3Props {
  onNext: () => void;
  onBack: () => void;
}

export const Step3AiProvider: React.FC<Step3Props> = ({ onNext, onBack }) => {
  const [selectedProvider, setSelectedProvider] = useState<'anthropic' | 'openai' | 'ollama' | 'custom'>('anthropic');
  const [keys, setKeys] = useState<{ [key: string]: string }>({
    anthropic: '',
    openai: '',
    ollama: 'http://localhost:11434',
    custom: 'http://localhost:8000/v1',
  });
  const [showKey, setShowKey] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [isTested, setIsTested] = useState(false);

  const providers = [
    {
      id: 'anthropic',
      name: 'Anthropic (Claude)',
      badge: 'Recommended for explanation and voice',
      defaultModel: 'claude-sonnet-4',
      explanationModel: 'Claude Sonnet',
      voiceModel: 'Claude Sonnet',
      icon: Bot,
    },
    {
      id: 'openai',
      name: 'OpenAI',
      badge: 'GPT models',
      defaultModel: 'gpt-4o',
      explanationModel: 'GPT-4o',
      voiceModel: 'GPT-4o-realtime',
      icon: Cpu,
    },
    {
      id: 'ollama',
      name: 'Local (Ollama)',
      badge: 'localhost:11434',
      defaultModel: 'llama3.3',
      explanationModel: 'Llama 3.3',
      voiceModel: 'Whisper local',
      icon: Server,
    },
    {
      id: 'custom',
      name: 'Custom endpoint',
      badge: 'OpenAI-compatible API',
      defaultModel: 'custom-model',
      explanationModel: 'Custom',
      voiceModel: 'Custom',
      icon: Cpu,
    },
  ];

  const currentProvider = providers.find((p) => p.id === selectedProvider) || providers[0];

  const handleKeyChange = (val: string) => {
    setKeys((prev) => ({ ...prev, [selectedProvider]: val }));
    setIsTested(false);
  };

  const handleTestConnection = () => {
    setIsTesting(true);
    setTimeout(() => {
      setIsTesting(false);
      setIsTested(true);
    }, 600);
  };

  return (
    <div className="min-h-screen w-full bg-[#171c26] text-white flex flex-col justify-between px-8 sm:px-12 md:px-20 lg:px-28 py-8 md:py-10 select-none">
      {/* Top Header */}
      <div className="w-full flex items-center justify-between pb-6 border-b border-[#222938]">
        <div className="flex items-center gap-3">
          <span className="text-xs font-bold tracking-widest text-[#598cf2] uppercase">
            OSCE SETUP / AI PROVIDER
          </span>
          <span className="text-xs text-[#878fa1]">Step 3 of 4</span>
        </div>

        <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#1f2430] border border-[#2b3245] text-xs text-[#878fa1]">
          <Lock className="w-3.5 h-3.5 text-[#878fa1]" />
          <span>Stronghold Encrypted</span>
        </div>
      </div>

      {/* Main 2-Column Section */}
      <div className="w-full my-auto py-8">
        <div className="mb-8">
          <h1 className="text-3xl sm:text-4xl font-bold text-white tracking-tight mb-2">
            Add LLM Provider
          </h1>
          <p className="text-base text-[#a0a8b9]">
            Keys are stored encrypted locally with Stronghold. Map roles to models later in Settings.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
          {/* Left Column: Providers List */}
          <div className="lg:col-span-5 space-y-3">
            <p className="text-xs font-bold tracking-widest text-[#878fa1] uppercase mb-3">
              PROVIDERS
            </p>
            {providers.map((p) => {
              const isSelected = selectedProvider === p.id;
              const Icon = p.icon;
              return (
                <div
                  key={p.id}
                  onClick={() => {
                    setSelectedProvider(p.id as any);
                    setIsTested(false);
                  }}
                  className={`p-4 rounded-xl border cursor-pointer transition-all ${
                    isSelected
                      ? 'bg-[#1f2430] border-[#598cf2] shadow-md'
                      : 'bg-[#1f2430]/60 border-[#2b3245] hover:border-[#3a445d]'
                  }`}
                >
                  <div className="flex items-center gap-3.5">
                    <div className="w-9 h-9 rounded-lg bg-[#252b3a] flex items-center justify-center text-[#598cf2]">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-white">{p.name}</span>
                        {isSelected && (
                          <div className="w-2 h-2 rounded-full bg-[#598cf2]" />
                        )}
                      </div>
                      <span className="text-xs text-[#878fa1]">{p.badge}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right Column: Active Provider Configuration */}
          <div className="lg:col-span-7 bg-[#1f2430] border border-[#2b3245] rounded-2xl p-8 shadow-xl">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-2xl font-bold text-white">
                {currentProvider.name}
              </h2>
              {isTested && (
                <span className="flex items-center gap-1.5 text-xs font-medium text-emerald-400 bg-emerald-950/50 border border-emerald-800/60 px-3 py-1 rounded-full">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Connected
                </span>
              )}
            </div>

            <p className="text-sm text-[#a0a8b9] mb-6">
              Connected role defaults: explanation, voice partner
            </p>

            <div className="space-y-5 mb-8">
              {/* API Key or Endpoint Input */}
              {selectedProvider === 'ollama' || selectedProvider === 'custom' ? (
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[#878fa1] mb-2">
                    ENDPOINT URL
                  </label>
                  <input
                    type="text"
                    value={keys[selectedProvider]}
                    onChange={(e) => handleKeyChange(e.target.value)}
                    placeholder="http://localhost:11434"
                    className="w-full px-4 py-3 rounded-xl bg-[#14171f] border border-[#2b3245] text-white text-sm font-mono focus:outline-none focus:border-[#598cf2]"
                  />
                  <p className="text-xs text-[#878fa1] mt-2">
                    Connects directly to your local model runner without sending code to external servers.
                  </p>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[#878fa1] mb-2">
                    API KEY
                  </label>
                  <div className="relative flex items-center">
                    <input
                      type={showKey ? 'text' : 'password'}
                      value={keys[selectedProvider]}
                      onChange={(e) => handleKeyChange(e.target.value)}
                      placeholder={selectedProvider === 'anthropic' ? 'sk-ant-api03-...' : 'sk-...'}
                      className="w-full pl-4 pr-12 py-3 rounded-xl bg-[#14171f] border border-[#2b3245] text-white text-sm font-mono focus:outline-none focus:border-[#598cf2]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey(!showKey)}
                      className="absolute right-3.5 p-1 text-[#878fa1] hover:text-white transition-colors"
                      title={showKey ? 'Hide key' : 'Show key'}
                    >
                      {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <p className="text-xs text-[#878fa1] mt-2">
                    Keys are encrypted in Stronghold. They are only used for explicitly requested interactions.
                  </p>
                </div>
              )}

              {/* Default Model */}
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#878fa1] mb-2">
                  DEFAULT MODEL
                </label>
                <input
                  type="text"
                  readOnly
                  value={currentProvider.defaultModel}
                  className="w-full px-4 py-3 rounded-xl bg-[#14171f] border border-[#2b3245] text-[#d1d5db] text-sm font-mono focus:outline-none"
                />
              </div>

              {/* Role Mapping */}
              <div className="p-4 rounded-xl bg-[#14171f] border border-[#2b3245]">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#878fa1] mb-2">
                  ROLE MAPPING
                </p>
                <div className="flex flex-wrap items-center gap-6 text-xs font-mono">
                  <div>
                    <span className="text-[#878fa1]">Explanation: </span>
                    <span className="text-[#598cf2] font-medium">{currentProvider.explanationModel}</span>
                  </div>
                  <div>
                    <span className="text-[#878fa1]">Voice Partner: </span>
                    <span className="text-[#598cf2] font-medium">{currentProvider.voiceModel}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Actions */}
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={handleTestConnection}
                disabled={isTesting}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#252b3a] hover:bg-[#2e3649] text-white font-medium text-xs border border-[#2b3245] transition-colors"
              >
                {isTesting && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#598cf2]" />}
                <span>{isTesting ? 'Testing connection...' : 'Test connection'}</span>
              </button>

              <button
                type="button"
                onClick={onNext}
                className="px-7 py-2.5 rounded-xl bg-[#4b7beb] hover:bg-[#3d6bd6] text-white font-semibold text-xs transition-all shadow-md active:scale-95"
              >
                Continue
              </button>

              <button
                type="button"
                onClick={onNext}
                className="text-xs text-[#878fa1] hover:text-white transition-colors"
              >
                Skip for now
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Step Indicator Footer */}
      <div className="w-full pt-6 border-t border-[#222938]">
        <div className="flex items-center justify-between mb-6">
          <button
            onClick={onBack}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1f2430] border border-[#2b3245] text-sm text-[#a0a8b9] hover:text-white hover:border-[#3a445d] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>

          <span className="text-xs text-[#878fa1]">
            Keys and model mappings can be configured anytime in Settings.
          </span>
        </div>

        <div className="flex items-center gap-12 sm:gap-16">
          <div className="flex items-center gap-3">
            <div className="w-6 h-6 rounded-full bg-[#252b3a] text-[#598cf2] flex items-center justify-center text-xs font-bold">
              ✓
            </div>
            <span className="text-sm text-[#878fa1]">Welcome</span>
          </div>

          <div className="flex items-center gap-3">
            <div className="w-6 h-6 rounded-full bg-[#252b3a] text-[#598cf2] flex items-center justify-center text-xs font-bold">
              ✓
            </div>
            <span className="text-sm text-[#878fa1]">Git account</span>
          </div>

          <div className="flex items-center gap-3">
            <div className="w-6 h-6 rounded-full bg-[#598cf2] text-white flex items-center justify-center text-xs font-bold shadow-sm">
              3
            </div>
            <span className="text-sm font-semibold text-white">AI provider</span>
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
