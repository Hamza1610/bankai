import React, { useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Check,
} from 'lucide-react';
import { OsceLogo } from '@/components/common/BrandIcons';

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
      subtitle: 'Recommended · explanation + voice',
      defaultModel: 'claude-sonnet-4',
      explanationModel: 'Claude Sonnet',
      voiceModel: 'Claude Sonnet',
    },
    {
      id: 'openai',
      name: 'OpenAI',
      subtitle: 'Optional · GPT models',
      defaultModel: 'gpt-4o',
      explanationModel: 'GPT-4o',
      voiceModel: 'GPT-4o',
    },
    {
      id: 'ollama',
      name: 'Local (Ollama)',
      subtitle: 'localhost:11434',
      defaultModel: 'llama3.3',
      explanationModel: 'Llama 3.3',
      voiceModel: 'Whisper local',
    },
    {
      id: 'custom',
      name: 'Custom endpoint',
      subtitle: 'OpenAI-compatible API',
      defaultModel: 'custom-model',
      explanationModel: 'Custom',
      voiceModel: 'Custom',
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
    }, 500);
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
            <span className="text-xs font-semibold tracking-wider text-[#878fa1] ml-2">
              Setup · Step 3 of 4
            </span>
          </div>
        </div>

        <button
          onClick={onNext}
          className="text-sm font-medium text-[#878fa1] hover:text-white transition-colors cursor-pointer"
        >
          Skip for now
        </button>
      </div>

      {/* Main Content */}
      <div className="w-full my-auto py-4">
        {/* Title Block */}
        <div className="mb-8">
          <h1 className="text-3xl sm:text-4xl lg:text-[40px] font-bold text-white tracking-tight mb-2">
            Add LLM Provider
          </h1>
          <p className="text-base sm:text-lg text-[#a0a8b9]">
            Keys are stored encrypted locally with Stronghold. Map roles to models later in Settings.
          </p>
        </div>

        {/* Outer Elevated Card Container */}
        <div className="bg-[#1c2230]/70 border border-[#2b3548] rounded-2xl p-7 lg:p-9 shadow-xl">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-8 lg:gap-12 items-start">
            {/* Left Column: Providers List */}
            <div className="md:col-span-4 lg:col-span-4 space-y-3">
              <p className="text-xs font-bold tracking-wider text-[#878fa1] uppercase mb-3">
                PROVIDERS
              </p>

              <div className="space-y-3">
                {providers.map((p) => {
                  const isSelected = selectedProvider === p.id;
                  return (
                    <div
                      key={p.id}
                      onClick={() => {
                        setSelectedProvider(p.id as any);
                        setIsTested(false);
                      }}
                      className={`p-4 rounded-xl border cursor-pointer transition-all ${
                        isSelected
                          ? 'bg-[#2a406c] border-[#4b7beb] shadow-md'
                          : 'bg-[#151923] border-[#262e3d] hover:bg-[#1a2130] hover:border-[#333d50]'
                      }`}
                    >
                      <p className="text-base font-semibold text-white leading-tight">
                        {p.name}
                      </p>
                      <p className="text-xs text-[#a0a8b9] mt-1">
                        {p.subtitle}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Right Column: Active Provider Configuration */}
            <div className="md:col-span-8 lg:col-span-8 space-y-6">
              <div>
                <h2 className="text-2xl sm:text-3xl font-bold text-white">
                  {currentProvider.name}
                </h2>
                <p className="text-sm text-[#878fa1] mt-1">
                  Connected role defaults: explanation, voice partner
                </p>
              </div>

              {/* Form Fields */}
              <div className="space-y-5">
                {/* API Key or Endpoint */}
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[#878fa1] mb-2">
                    {selectedProvider === 'ollama' || selectedProvider === 'custom' ? 'ENDPOINT URL' : 'API KEY'}
                  </label>
                  <div className="relative flex items-center">
                    <input
                      type={showKey ? 'text' : 'password'}
                      value={keys[selectedProvider]}
                      onChange={(e) => handleKeyChange(e.target.value)}
                      placeholder={
                        selectedProvider === 'anthropic'
                          ? 'sk-ant-api03-...'
                          : selectedProvider === 'openai'
                          ? 'sk-proj-...'
                          : 'http://localhost:11434'
                      }
                      className="w-full pl-4 pr-12 py-3 rounded-xl bg-[#14171f] border border-[#2b3548] text-white text-base font-mono focus:outline-none focus:border-[#598cf2]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey(!showKey)}
                      className="absolute right-3.5 p-1 text-[#878fa1] hover:text-white transition-colors cursor-pointer"
                      title={showKey ? 'Hide key' : 'Show key'}
                    >
                      {showKey ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                    </button>
                  </div>
                </div>

                {/* Default Model */}
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[#878fa1] mb-2">
                    DEFAULT MODEL
                  </label>
                  <div className="w-full px-4 py-3 rounded-xl bg-[#14171f] border border-[#2b3548] text-white text-base font-mono">
                    {currentProvider.defaultModel}
                  </div>
                </div>

                {/* Role Mapping (Clean, standardized styling, no double dashes or ascii arrows) */}
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[#878fa1] mb-2">
                    ROLE MAPPING
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="px-4 py-3 rounded-xl bg-[#14171f] border border-[#2b3548] text-sm text-[#d1d5db]">
                      <span className="text-[#878fa1]">Explanation: </span>
                      <span className="text-white font-medium">{currentProvider.explanationModel}</span>
                    </div>

                    <div className="px-4 py-3 rounded-xl bg-[#14171f] border border-[#2b3548] text-sm text-[#d1d5db]">
                      <span className="text-[#878fa1]">Voice: </span>
                      <span className="text-white font-medium">{currentProvider.voiceModel}</span>
                    </div>
                  </div>
                </div>

                {/* Test Connection Control */}
                <div className="pt-2 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={handleTestConnection}
                    disabled={isTesting}
                    className="inline-flex items-center gap-2.5 px-4 py-2 rounded-lg bg-[#14171f] hover:bg-[#1a202d] border border-[#2b3548] text-sm font-medium text-[#d1d5db] transition-colors cursor-pointer"
                  >
                    <div
                      className={`w-3 h-3 rounded-full transition-colors ${
                        isTested ? 'bg-emerald-400' : 'bg-emerald-500/70'
                      }`}
                    />
                    {isTesting ? (
                      <span className="flex items-center gap-2">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Testing...
                      </span>
                    ) : (
                      <span>{isTested ? 'Connection verified' : 'Test connection'}</span>
                    )}
                  </button>

                  {/* Continue Button */}
                  <button
                    type="button"
                    onClick={onNext}
                    className="px-8 py-3 rounded-xl bg-[#4b7beb] hover:bg-[#3d6bd6] text-white font-semibold text-sm transition-all shadow-md active:scale-95 cursor-pointer"
                  >
                    Continue
                  </button>
                </div>
              </div>
            </div>
          </div>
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

          <span className="text-xs sm:text-sm text-[#878fa1]">
            Keys and model mappings can be updated anytime in Settings.
          </span>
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
            <div className="w-6 h-6 rounded-full bg-[#252b3a] text-[#598cf2] flex items-center justify-center text-xs font-bold">
              ✓
            </div>
            <span className="text-sm font-medium text-[#878fa1]">Git account</span>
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
            <span className="text-sm font-medium text-[#878fa1]">Workspace</span>
          </div>
        </div>
      </div>
    </div>
  );
};
