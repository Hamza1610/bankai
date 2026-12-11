import React, { useState } from 'react';
import {
  Eye,
  EyeOff,
  Loader2,
  CheckCircle2,
  AlertCircle,
  ChevronDown,
} from 'lucide-react';
import { BankaiLogo } from '@/components/common/BrandIcons';
import {
  getLlmProviderClient,
  LlmProviderType,
  LlmModelInfo,
  RoleMapping,
} from '@/features/ai-providers';

export interface VerifiedLlmConfig {
  provider: LlmProviderType;
  endpointUrl: string;
  apiKey: string;
  selectedModel: string;
  explanationModel: string;
  voicePartnerMode: string;
  voiceSupported: boolean;
}

interface Step3Props {
  onNext: () => void;
  onBack: () => void;
  onProviderVerified?: (config: VerifiedLlmConfig) => void;
}

interface ProviderMeta {
  id: LlmProviderType;
  name: string;
  subtitle: string;
  defaultEndpoint?: string;
}

const PROVIDERS: ProviderMeta[] = [
  {
    id: 'anthropic',
    name: 'Anthropic (Claude)',
    subtitle: 'Cloud API · Claude models',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    subtitle: 'Cloud API · GPT models',
  },
  {
    id: 'gemini',
    name: 'Google (Gemini)',
    subtitle: 'Cloud API · Gemini models',
  },
  {
    id: 'ollama',
    name: 'Local (Ollama)',
    subtitle: 'localhost:11434 · /api/tags',
    defaultEndpoint: 'http://localhost:11434',
  },
  {
    id: 'custom',
    name: 'Custom endpoint',
    subtitle: 'OpenAI-compatible API',
    defaultEndpoint: 'http://localhost:8000/v1',
  },
];

export const Step3AiProvider: React.FC<Step3Props> = ({
  onNext,
  onBack,
  onProviderVerified,
}) => {
  const [selectedProvider, setSelectedProvider] = useState<LlmProviderType>('anthropic');
  const [keys, setKeys] = useState<{ [key in LlmProviderType]: string }>({
    anthropic: '',
    openai: '',
    gemini: '',
    ollama: 'http://localhost:11434',
    custom: 'http://localhost:8000/v1',
  });
  const [customApiKey, setCustomApiKey] = useState('');
  const [selectedModels, setSelectedModels] = useState<{ [key in LlmProviderType]?: string }>({});
  const [availableModels, setAvailableModels] = useState<{ [key in LlmProviderType]?: LlmModelInfo[] }>({});
  const [roleMappings, setRoleMappings] = useState<{ [key in LlmProviderType]?: RoleMapping }>({});

  const [showKey, setShowKey] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [testStatus, setTestStatus] = useState<{
    tested: boolean;
    success: boolean;
    latencyMs?: number;
    errorMessage?: string;
  }>({
    tested: false,
    success: false,
  });

  const activeProvider = PROVIDERS.find((p) => p.id === selectedProvider) || PROVIDERS[0];
  const isUrlField = selectedProvider === 'ollama' || selectedProvider === 'custom';

  const handleProviderSelect = (providerId: LlmProviderType) => {
    setSelectedProvider(providerId);
    const hasVerifiedModels = (availableModels[providerId]?.length ?? 0) > 0;
    setTestStatus({
      tested: hasVerifiedModels,
      success: hasVerifiedModels,
    });
  };

  const handleKeyChange = (val: string) => {
    setKeys((prev) => ({ ...prev, [selectedProvider]: val }));
    setAvailableModels((prev) => ({ ...prev, [selectedProvider]: undefined }));
    setSelectedModels((prev) => ({ ...prev, [selectedProvider]: undefined }));
    setRoleMappings((prev) => ({ ...prev, [selectedProvider]: undefined }));
    setTestStatus({ tested: false, success: false });
  };

  const handleCustomApiKeyChange = (val: string) => {
    setCustomApiKey(val);
    setTestStatus({ tested: false, success: false });
  };

  const handleModelChange = (modelId: string) => {
    setSelectedModels((prev) => ({ ...prev, [selectedProvider]: modelId }));
    const client = getLlmProviderClient(selectedProvider);
    const updatedMapping = client.getDefaultRoleMapping(modelId, availableModels[selectedProvider]);
    setRoleMappings((prev) => ({ ...prev, [selectedProvider]: updatedMapping }));

    const currentEndpoint = isUrlField ? keys[selectedProvider] : client.defaultEndpoint;
    const currentKey = selectedProvider === 'custom' ? customApiKey : isUrlField ? '' : keys[selectedProvider];
    onProviderVerified?.({
      provider: selectedProvider,
      endpointUrl: currentEndpoint,
      apiKey: currentKey,
      selectedModel: modelId,
      explanationModel: updatedMapping.explanation,
      voicePartnerMode: updatedMapping.voicePartner,
      voiceSupported: updatedMapping.voiceSupported,
    });
  };

  const handleTestConnection = async () => {
    setIsTesting(true);
    setTestStatus({ tested: false, success: false });

    try {
      const client = getLlmProviderClient(selectedProvider);
      const currentVal = keys[selectedProvider];
      const endpoint = isUrlField ? currentVal : undefined;
      const apiKey =
        selectedProvider === 'custom'
          ? customApiKey
          : isUrlField
          ? ''
          : currentVal;

      const result = await client.testConnection(apiKey, endpoint);

      if (result.success) {
        setAvailableModels((prev) => ({ ...prev, [selectedProvider]: result.models }));
        setRoleMappings((prev) => ({ ...prev, [selectedProvider]: result.roleMapping }));
        setSelectedModels((prev) => ({ ...prev, [selectedProvider]: result.defaultModel }));
        setTestStatus({
          tested: true,
          success: true,
          latencyMs: result.latencyMs,
        });
        onProviderVerified?.({
          provider: selectedProvider,
          endpointUrl: endpoint || client.defaultEndpoint,
          apiKey,
          selectedModel: result.defaultModel,
          explanationModel: result.roleMapping.explanation,
          voicePartnerMode: result.roleMapping.voicePartner,
          voiceSupported: result.roleMapping.voiceSupported,
        });
      } else {
        setAvailableModels((prev) => ({ ...prev, [selectedProvider]: undefined }));
        setSelectedModels((prev) => ({ ...prev, [selectedProvider]: undefined }));
        setRoleMappings((prev) => ({ ...prev, [selectedProvider]: undefined }));
        setTestStatus({
          tested: true,
          success: false,
          errorMessage: result.error.message,
        });
      }
    } catch (err: any) {
      setTestStatus({
        tested: true,
        success: false,
        errorMessage: err.message || 'Connection test failed',
      });
    } finally {
      setIsTesting(false);
    }
  };

  const currentRoleMapping = roleMappings[selectedProvider];
  const currentModelList = availableModels[selectedProvider];
  const currentSelectedModel = selectedModels[selectedProvider];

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
          <span className="text-xs font-semibold tracking-wider text-text-muted ml-1">
            Setup · Step 3 of 4
          </span>
        </div>

        <button
          onClick={onNext}
          className="text-sm font-medium text-text-muted hover:text-text-primary transition-colors cursor-pointer"
        >
          Skip for now
        </button>
      </div>

      {/* Main Content */}
      <div className="w-full my-auto py-4">
        {/* Title Block */}
        <div className="mb-8">
          <h1 className="text-2xl sm:text-3xl lg:text-4xl font-bold text-text-primary tracking-tight mb-2">
            Add LLM Provider
          </h1>
          <p className="text-base sm:text-lg text-text-secondary">
            Keys are stored encrypted locally with Stronghold. Map roles to models later in Settings.
          </p>
        </div>

        {/* Outer Elevated Card Container */}
        <div className="bg-app-elevated/70 border border-app-border rounded-2xl p-7 lg:p-9 shadow-xl">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-8 lg:gap-12 items-start">
            {/* Left Column: Providers List */}
            <div className="md:col-span-4 lg:col-span-4 space-y-3">
              <p className="text-xs font-bold tracking-wider text-text-muted uppercase mb-3">
                PROVIDERS
              </p>

              <div className="space-y-3">
                {PROVIDERS.map((p) => {
                  const isSelected = selectedProvider === p.id;
                  const isVerified = (availableModels[p.id]?.length ?? 0) > 0;
                  return (
                    <div
                      key={p.id}
                      onClick={() => handleProviderSelect(p.id)}
                      className={`p-4 rounded-xl border cursor-pointer transition-all ${
                        isSelected
                          ? 'bg-[#2a406c] text-white border-[#4b7beb] shadow-md'
                          : 'bg-app-sidebar border-app-border hover:bg-app-elevated text-text-primary'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-base font-semibold leading-tight">
                          {p.name}
                        </p>
                        {isVerified && (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                        )}
                      </div>
                      <p className="text-xs text-text-secondary mt-1">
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
                <h2 className="text-2xl sm:text-3xl font-bold text-text-primary">
                  {activeProvider.name}
                </h2>
                <p className="text-sm text-text-muted mt-1">
                  Models and role mappings are loaded directly from the live provider endpoint
                </p>
              </div>

              {/* Form Fields */}
              <div className="space-y-5">
                {/* API Key or Endpoint */}
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-text-muted mb-2">
                    {isUrlField ? 'ENDPOINT URL' : 'API KEY'}
                  </label>
                  <div className="relative flex items-center">
                    <input
                      type={showKey || isUrlField ? 'text' : 'password'}
                      value={keys[selectedProvider]}
                      onChange={(e) => handleKeyChange(e.target.value)}
                      placeholder={
                        selectedProvider === 'anthropic'
                          ? 'sk-ant-api03-...'
                          : selectedProvider === 'openai'
                          ? 'sk-proj-...'
                          : selectedProvider === 'gemini'
                          ? 'AIza...'
                          : activeProvider.defaultEndpoint || 'https://...'
                      }
                      className="w-full pl-4 pr-12 py-3 rounded-xl bg-app-editor border border-app-border text-text-primary text-base font-mono focus:outline-none focus:border-[#598cf2]"
                    />
                    {!isUrlField && (
                      <button
                        type="button"
                        onClick={() => setShowKey(!showKey)}
                        className="absolute right-3.5 p-1 text-text-muted hover:text-text-primary transition-colors cursor-pointer"
                        title={showKey ? 'Hide key' : 'Show key'}
                      >
                        {showKey ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                      </button>
                    )}
                  </div>
                </div>

                {/* Optional API Key for Custom OpenAI-compatible Endpoints */}
                {selectedProvider === 'custom' && (
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-text-muted mb-2">
                      API KEY (OPTIONAL)
                    </label>
                    <div className="relative flex items-center">
                      <input
                        type={showKey ? 'text' : 'password'}
                        value={customApiKey}
                        onChange={(e) => handleCustomApiKeyChange(e.target.value)}
                        placeholder="Optional Bearer token"
                        className="w-full pl-4 pr-12 py-3 rounded-xl bg-app-editor border border-app-border text-text-primary text-base font-mono focus:outline-none focus:border-[#598cf2]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowKey(!showKey)}
                        className="absolute right-3.5 p-1 text-text-muted hover:text-text-primary transition-colors cursor-pointer"
                        title={showKey ? 'Hide key' : 'Show key'}
                      >
                        {showKey ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                      </button>
                    </div>
                  </div>
                )}

                {/* Default Model (Strictly populated from API response) */}
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-text-muted mb-2">
                    DEFAULT MODEL
                  </label>
                  {currentModelList && currentModelList.length > 0 ? (
                    <div className="relative">
                      <select
                        value={currentSelectedModel || ''}
                        onChange={(e) => handleModelChange(e.target.value)}
                        className="w-full px-4 py-3 rounded-xl bg-app-editor border border-app-border text-text-primary text-base font-mono appearance-none focus:outline-none focus:border-[#598cf2] cursor-pointer"
                      >
                        {currentModelList.map((m) => (
                          <option key={m.id} value={m.id} className="bg-app-editor text-text-primary font-mono">
                            {m.name || m.id} {m.supportsVoice ? '(Native Voice)' : ''}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="absolute right-4 top-4 w-4 h-4 text-text-muted pointer-events-none" />
                    </div>
                  ) : (
                    <div className="w-full px-4 py-3 rounded-xl bg-app-editor border border-app-border text-text-muted text-base">
                      Test connection to fetch available models
                    </div>
                  )}
                </div>

                {/* Role Mapping */}
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-text-muted mb-2">
                    ROLE MAPPING
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="px-4 py-3 rounded-xl bg-app-editor border border-app-border text-sm text-text-secondary">
                      <span className="text-text-muted">Explanation: </span>
                      <span className={currentRoleMapping ? 'text-text-primary font-medium' : 'text-text-muted'}>
                        {currentRoleMapping ? currentRoleMapping.explanation : 'Pending model fetch'}
                      </span>
                    </div>

                    <div className="px-4 py-3 rounded-xl bg-app-editor border border-app-border text-sm text-text-secondary">
                      <span className="text-text-muted">Voice: </span>
                      <span className={currentRoleMapping ? 'text-text-primary font-medium' : 'text-text-muted'}>
                        {currentRoleMapping ? currentRoleMapping.voicePartner : 'Pending model fetch'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Status Notice on failure */}
                {testStatus.tested && !testStatus.success && testStatus.errorMessage && (
                  <div className="p-3 rounded-xl bg-[var(--alert-error-bg)] border border-[var(--alert-error-border)] flex items-center gap-3 text-[var(--alert-error-text)] text-sm">
                    <AlertCircle className="w-4 h-4 shrink-0 text-rose-500" />
                    <span>{testStatus.errorMessage}</span>
                  </div>
                )}

                {/* Test Connection Control */}
                <div className="pt-2 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={handleTestConnection}
                    disabled={isTesting}
                    className="inline-flex items-center gap-2.5 px-4 py-2.5 rounded-lg bg-app-editor hover:bg-[#1a202d] border border-app-border text-sm font-medium text-text-secondary transition-colors cursor-pointer"
                  >
                    <div
                      className={`w-3 h-3 rounded-full transition-colors ${
                        testStatus.tested && testStatus.success
                          ? 'bg-emerald-400 ring-2 ring-emerald-500/30'
                          : testStatus.tested && !testStatus.success
                          ? 'bg-rose-500 ring-2 ring-rose-500/30'
                          : 'bg-[#525b6e]'
                      }`}
                    />
                    {isTesting ? (
                      <span className="flex items-center gap-2">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Testing...
                      </span>
                    ) : testStatus.tested && testStatus.success ? (
                      <span className="flex items-center gap-1.5 text-emerald-400">
                        <CheckCircle2 className="w-4 h-4" />
                        Connected {testStatus.latencyMs !== undefined ? `(${testStatus.latencyMs}ms)` : ''}
                      </span>
                    ) : (
                      <span>Test connection</span>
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
            className="px-6 py-2.5 rounded-xl bg-app-elevated hover:bg-app-elevated border border-app-border text-text-primary text-sm font-medium transition-colors cursor-pointer"
          >
            Back
          </button>

          <span className="text-xs sm:text-sm text-text-muted">
            Keys and model mappings can be updated anytime in Settings.
          </span>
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
            <div className="w-6 h-6 rounded-full bg-app-elevated text-[#598cf2] flex items-center justify-center text-xs font-bold">
              ✓
            </div>
            <span className="text-sm font-medium text-text-muted">Git account</span>
          </div>

          <div className="flex items-center gap-3">
            <div className="w-6 h-6 rounded-full bg-[#598cf2] text-white flex items-center justify-center text-xs font-bold shadow-sm">
              3
            </div>
            <span className="text-sm font-semibold text-text-primary">AI provider</span>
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
