import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Eye,
  EyeOff,
  Loader2,
  ShieldCheck,
  X,
} from 'lucide-react';
import { BankaiLogo } from '@/components/common/BrandIcons';
import { AccessTokenModal } from '@/components/setup/git-auth/AccessTokenModal';
import type { VerifiedLlmConfig } from '@/components/setup/Step3AiProvider';
import {
  getLlmProviderClient,
  LlmModelInfo,
  LlmProviderType,
} from '@/features/ai-providers';
import {
  getGitForgeClient,
  GitAccountProfile,
  GitForgeType,
} from '@/features/git-providers';
import {
  createBrowserSpeechTts,
  enumerateAudioDevices,
  MicStreamHandle,
  startMicStream,
  TtsEngine,
} from '@/features/voice/audioPipeline';
import { createPiperTtsEngine } from '@/features/voice/piperTts';
import {
  clearVoiceTraceHistory,
  disposeNeuralVoiceWorker,
  getVoiceTraceHistory,
  subscribeVoiceTrace,
  transcribeWithWhisperWorker,
  warmupNeuralVoiceWorker,
} from '@/features/voice/neuralWorkerClient';
import { backendApi, isTauriRuntime } from '@/features/backend/tauriApi';
import { applyUiScale, getStoredUiScale, UI_SCALE_OPTIONS } from '@/features/backend/uiScale';
import type {
  AppPreferencesRecord,
  GitAccountRecord,
  HostVerificationResult,
  LlmProviderRecord,
  LocalDataStatsRecord,
  PartnerMode,
  VoicePackProgressEvent,
  VoicePackStatus,
} from '@/features/backend/types';

export type SettingsTab =
  | 'llm'
  | 'accounts'
  | 'voice'
  | 'appearance'
  | 'keybindings'
  | 'privacy';

export interface KeybindingDef {
  id: string;
  label: string;
  shortcut: string;
}

export const DEFAULT_KEYBINDINGS: KeybindingDef[] = [
  { id: 'open-project', label: 'Open project', shortcut: 'Ctrl + O' },
  { id: 'quick-open', label: 'Quick open', shortcut: 'Ctrl + P' },
  { id: 'search-repo', label: 'Search in repository', shortcut: 'Ctrl + Shift + F' },
  { id: 'toggle-terminal', label: 'Toggle terminal', shortcut: 'Ctrl + `' },
  { id: 'voice-partner', label: 'Voice Partner', shortcut: 'Ctrl + Shift + V' },
  { id: 'push-to-talk', label: 'Push to talk', shortcut: 'Hold Space' },
  { id: 'settings', label: 'Settings', shortcut: 'Ctrl + ,' },
];

export const DEFAULT_APP_PREFERENCES: AppPreferencesRecord = {
  theme: 'dark',
  editorFontSize: 13,
  interfaceDensity: 'comfortable',
  partnerDefaultMode: 'teach',
  voiceGuidanceEnabled: true,
  micOffByDefault: true,
  audioInputDevice: 'System microphone',
  audioOutputDevice: 'System speakers',
  pushToTalkShortcut: 'Hold Space',
  keybindingsJson: '{}',
  updatedAt: 0,
};

export interface SettingsService {
  listLlmProviders: () => Promise<LlmProviderRecord[]>;
  saveLlmProvider: (record: LlmProviderRecord, apiKey: string) => Promise<LlmProviderRecord>;
  deleteLlmProvider: (providerId: string) => Promise<void>;
  listGitAccounts: () => Promise<GitAccountRecord[]>;
  saveGitAccount: (record: GitAccountRecord, token: string) => Promise<GitAccountRecord>;
  deleteGitAccount: (accountId: string) => Promise<void>;
  getAppPreferences: () => Promise<AppPreferencesRecord>;
  saveAppPreferences: (prefs: AppPreferencesRecord) => Promise<AppPreferencesRecord>;
  getLocalDataStats: () => Promise<LocalDataStatsRecord>;
  clearLocalHistory: () => Promise<void>;
  getVoicePackStatus?: () => Promise<VoicePackStatus>;
  downloadVoicePack?: () => Promise<VoicePackStatus>;
  deleteVoicePack?: () => Promise<void>;
  onVoicePackProgress?: (cb: (event: VoicePackProgressEvent) => void) => Promise<() => void>;
}

const defaultSettingsService: SettingsService = {
  listLlmProviders: () =>
    isTauriRuntime() ? backendApi.listLlmProviders() : Promise.resolve([]),
  saveLlmProvider: async (record, apiKey) => {
    if (!isTauriRuntime()) return record;
    if (record.secretRef && apiKey) {
      await backendApi.saveSecret(record.secretRef, apiKey);
    }
    return backendApi.saveLlmProvider(record);
  },
  deleteLlmProvider: (id) =>
    isTauriRuntime() ? backendApi.deleteLlmProvider(id) : Promise.resolve(),
  listGitAccounts: () =>
    isTauriRuntime() ? backendApi.listGitAccounts() : Promise.resolve([]),
  saveGitAccount: async (record, token) => {
    if (!isTauriRuntime()) return record;
    if (record.secretRef && token) {
      await backendApi.saveSecret(record.secretRef, token);
    }
    return backendApi.saveGitAccount(record);
  },
  deleteGitAccount: (id) =>
    isTauriRuntime() ? backendApi.deleteGitAccount(id) : Promise.resolve(),
  getAppPreferences: () =>
    isTauriRuntime()
      ? backendApi.getAppPreferences()
      : Promise.resolve(DEFAULT_APP_PREFERENCES),
  saveAppPreferences: (prefs) =>
    isTauriRuntime() ? backendApi.saveAppPreferences(prefs) : Promise.resolve(prefs),
  getLocalDataStats: () =>
    isTauriRuntime()
      ? backendApi.getLocalDataStats()
      : Promise.resolve({
          projectCount: 0,
          activityCount: 0,
          indexedFileCount: 0,
          indexedSymbolCount: 0,
          chatSessionCount: 0,
          chatMessageCount: 0,
        }),
  clearLocalHistory: () =>
    isTauriRuntime() ? backendApi.clearLocalHistory() : Promise.resolve(),
  getVoicePackStatus: () =>
    isTauriRuntime()
      ? backendApi.getVoicePackStatus()
      : Promise.resolve({
          status: 'missing',
          rootDir: '',
          totalBytes: 0,
          downloadedFiles: 0,
          requiredFiles: 14,
          missingFiles: [],
          errorMessage: null,
        }),
  downloadVoicePack: () =>
    isTauriRuntime()
      ? backendApi.downloadVoicePack()
      : Promise.reject(new Error('Voice pack download requires desktop Tauri runtime.')),
  deleteVoicePack: () =>
    isTauriRuntime() ? backendApi.deleteVoicePack() : Promise.resolve(),
  onVoicePackProgress: (cb) =>
    isTauriRuntime() ? backendApi.onVoicePackProgress(cb) : Promise.resolve(() => {}),
};

interface SettingsPageProps {
  initialTab?: SettingsTab;
  backLabel?: string;
  activeLlmConfig: VerifiedLlmConfig | null;
  connectedGitAccount: GitAccountProfile | null;
  preferences: AppPreferencesRecord;
  onBack: () => void;
  onTryVoicePartner: () => void;
  onLlmConfigUpdated: (config: VerifiedLlmConfig | null) => void;
  onGitAccountUpdated: (account: GitAccountProfile | null) => void;
  onPreferencesUpdated: (prefs: AppPreferencesRecord) => void;
  onVoicePackStatusChange?: (status: VoicePackStatus) => void;
  onLocalHistoryCleared?: () => void;
  service?: SettingsService;
  verifyHostFn?: (instanceUrl: string, userAgent: string) => Promise<HostVerificationResult>;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  initialTab = 'llm',
  backLabel = 'Back to workspace',
  activeLlmConfig,
  connectedGitAccount,
  preferences,
  onBack,
  onTryVoicePartner,
  onLlmConfigUpdated,
  onGitAccountUpdated,
  onPreferencesUpdated,
  onVoicePackStatusChange,
  onLocalHistoryCleared,
  service = defaultSettingsService,
  verifyHostFn,
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const [llmRecords, setLlmRecords] = useState<LlmProviderRecord[]>([]);
  const [gitRecords, setGitRecords] = useState<GitAccountRecord[]>([]);
  const [localStats, setLocalStats] = useState<LocalDataStatsRecord | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // LLM Provider Edit Modal state
  const [editingLlm, setEditingLlm] = useState<LlmProviderType | null>(null);
  const [llmApiKeyInput, setLlmApiKeyInput] = useState('');
  const [llmEndpointInput, setLlmEndpointInput] = useState('');
  const [llmShowSecret, setLlmShowSecret] = useState(false);
  const [llmModels, setLlmModels] = useState<LlmModelInfo[]>([]);
  const [llmSelectedModel, setLlmSelectedModel] = useState('');
  const [llmTesting, setLlmTesting] = useState(false);
  const [llmSaving, setLlmSaving] = useState(false);
  const [llmError, setLlmError] = useState<string | null>(null);

  // Accounts Connect / Manage Modal state
  const [connectingGitProvider, setConnectingGitProvider] = useState<GitForgeType | null>(null);
  const [gitTokenError, setGitTokenError] = useState<string | null>(null);
  const [gitValidating, setGitValidating] = useState(false);
  const [managingGitRecord, setManagingGitRecord] = useState<GitAccountRecord | null>(null);
  const [showPermissionsModal, setShowPermissionsModal] = useState(false);

  // Voice Partner modals state
  const [showStyleModal, setShowStyleModal] = useState(false);
  const [showAudioDevicesModal, setShowAudioDevicesModal] = useState(false);
  const [enumeratedInputs, setEnumeratedInputs] = useState<MediaDeviceInfo[]>([]);
  const [enumeratedOutputs, setEnumeratedOutputs] = useState<MediaDeviceInfo[]>([]);
  const [showShortcutModal, setShowShortcutModal] = useState(false);
  const [voicePackStatus, setVoicePackStatus] = useState<VoicePackStatus | null>(null);
  const [voicePackDownloading, setVoicePackDownloading] = useState(false);
  const [voicePackProgress, setVoicePackProgress] = useState<VoicePackProgressEvent | null>(null);
  const [voicePackError, setVoicePackError] = useState<string | null>(null);
  const [voiceTesting, setVoiceTesting] = useState(false);
  const [voiceTestState, setVoiceTestState] = useState<string | null>(null);
  const [micTesting, setMicTesting] = useState(false);
  const [micTestLevel, setMicTestLevel] = useState(0);
  const [micTestState, setMicTestState] = useState<string | null>(null);
  const [recordedMicSample, setRecordedMicSample] = useState<{
    pcm16k: number[];
    wavBytes: number[];
    peakRms: number;
    byteCount: number;
  } | null>(null);
  const [transcribingSample, setTranscribingSample] = useState(false);
  const [sampleTranscript, setSampleTranscript] = useState<string | null>(null);
  const [voiceTraceLines, setVoiceTraceLines] = useState<string[]>(() => getVoiceTraceHistory());

  const voiceTestEngineRef = useRef<TtsEngine | null>(null);
  const micTestHandleRef = useRef<MicStreamHandle | null>(null);
  const micTestTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const micPeakRmsRef = useRef(0);

  // Keybindings state
  const [keybindingSearch, setKeybindingSearch] = useState('');
  const [rebindingId, setRebindingId] = useState<string | null>(null);

  // Appearance font edit & UI scale state
  const [editingFontSize, setEditingFontSize] = useState(false);
  const [uiScale, setUiScale] = useState<number>(() => getStoredUiScale());

  useEffect(() => {
    const onScaleChanged = (ev: Event) => {
      const next = (ev as CustomEvent<number>).detail;
      if (typeof next === 'number' && Number.isFinite(next)) {
        setUiScale(next);
      }
    };
    window.addEventListener('bankai-ui-scale', onScaleChanged);
    return () => window.removeEventListener('bankai-ui-scale', onScaleChanged);
  }, []);

  // Privacy & Data modals state
  const [privacyModal, setPrivacyModal] = useState<'telemetry' | 'cloud' | 'local' | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [isClearingHistory, setIsClearingHistory] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [llms, gits, stats, vpStatus] = await Promise.all([
        service.listLlmProviders(),
        service.listGitAccounts(),
        service.getLocalDataStats(),
        service.getVoicePackStatus ? service.getVoicePackStatus().catch(() => null) : Promise.resolve(null),
      ]);
      setLlmRecords(llms);
      setGitRecords(gits);
      setLocalStats(stats);
      if (vpStatus) {
        setVoicePackStatus(vpStatus);
        onVoicePackStatusChange?.(vpStatus);
      }
    } catch {
      // Ignore transient errors
    }
  }, [service]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    const unsub = subscribeVoiceTrace((line) => {
      setVoiceTraceLines((prev) => [...prev.slice(-49), line]);
    });
    return () => {
      unsub();
      voiceTestEngineRef.current?.stop();
      micTestHandleRef.current?.stop();
      if (micTestTimerRef.current !== null) {
        clearTimeout(micTestTimerRef.current);
      }
    };
  }, []);

  const updatePrefs = async (patch: Partial<AppPreferencesRecord>) => {
    const next: AppPreferencesRecord = {
      ...preferences,
      ...patch,
      updatedAt: Date.now(),
    };
    const saved = await service.saveAppPreferences(next);
    onPreferencesUpdated(saved);
  };

  // --- LLM Provider modal handlers ---
  const openLlmEditor = (provider: LlmProviderType) => {
    const client = getLlmProviderClient(provider);
    const existing = llmRecords.find((r) => r.provider === provider);
    const fromActive = activeLlmConfig?.provider === provider ? activeLlmConfig : null;

    setEditingLlm(provider);
    setLlmEndpointInput(
      existing?.endpointUrl || fromActive?.endpointUrl || client.defaultEndpoint
    );
    setLlmApiKeyInput(fromActive?.apiKey || '');
    setLlmSelectedModel(existing?.selectedModel || fromActive?.selectedModel || '');
    setLlmModels([]);
    setLlmError(null);
    setLlmShowSecret(false);
  };

  const handleTestAndLoadLlmModels = async () => {
    if (!editingLlm) return;
    setLlmTesting(true);
    setLlmError(null);
    try {
      const client = getLlmProviderClient(editingLlm);
      const res = await client.testConnection(llmApiKeyInput, llmEndpointInput);
      if (!res.success) {
        setLlmError(res.error.message);
        setLlmModels([]);
        return;
      }
      setLlmModels(res.models);
      setLlmSelectedModel((prev) =>
        res.models.some((m) => m.id === prev) ? prev : res.defaultModel
      );
    } catch (err: any) {
      setLlmError(err?.message || 'Failed to verify LLM provider.');
    } finally {
      setLlmTesting(false);
    }
  };

  const handleSaveLlmConfig = async () => {
    if (!editingLlm || llmSaving) return;
    setLlmError(null);
    setLlmSaving(true);

    try {
      const client = getLlmProviderClient(editingLlm);
      let modelToSave = llmSelectedModel.trim();
      let modelsForMapping = llmModels;

      // Auto-verify live models if user pasted credentials and clicked Save directly
      if (!modelToSave) {
        const res = await client.testConnection(llmApiKeyInput, llmEndpointInput);
        if (!res.success) {
          setLlmError(res.error.message);
          return;
        }
        modelsForMapping = res.models;
        modelToSave = res.defaultModel;
        setLlmModels(res.models);
        setLlmSelectedModel(res.defaultModel);
      }

      const mapping = client.getDefaultRoleMapping(modelToSave, modelsForMapping);
      const secretRef = llmApiKeyInput.trim() ? `vault:llm:${editingLlm}` : null;

      const record: LlmProviderRecord = {
        id: llmRecords.find((r) => r.provider === editingLlm)?.id || '',
        provider: editingLlm,
        endpointUrl: llmEndpointInput.trim() || client.defaultEndpoint,
        selectedModel: modelToSave,
        explanationModel: mapping.explanation,
        voicePartnerMode: mapping.voicePartner,
        voiceSupported: mapping.voiceSupported,
        secretRef,
        isDefault: true,
        lastVerifiedAt: Date.now(),
      };

      const saved = await service.saveLlmProvider(record, llmApiKeyInput.trim());
      onLlmConfigUpdated({
        provider: editingLlm,
        endpointUrl: saved.endpointUrl,
        apiKey: llmApiKeyInput.trim(),
        selectedModel: saved.selectedModel,
        explanationModel: saved.explanationModel,
        voicePartnerMode: saved.voicePartnerMode,
        voiceSupported: saved.voiceSupported,
      });

      await loadAll();
      setEditingLlm(null);
      setStatusMessage(`Saved ${editingLlm} (${saved.selectedModel}).`);
    } catch (err: any) {
      setLlmError(
        typeof err === 'string'
          ? err
          : err?.message || 'Failed to save LLM provider configuration.'
      );
    } finally {
      setLlmSaving(false);
    }
  };

  const handleRemoveLlmProvider = async (record: LlmProviderRecord) => {
    await service.deleteLlmProvider(record.id);
    if (activeLlmConfig?.provider === record.provider) {
      onLlmConfigUpdated(null);
    }
    await loadAll();
    setEditingLlm(null);
  };

  // --- Accounts handlers ---
  const handleConnectGitToken = async (
    accountName: string,
    token: string,
    instanceUrl?: string
  ) => {
    if (!connectingGitProvider) return;
    setGitValidating(true);
    setGitTokenError(null);

    try {
      const client = getGitForgeClient(connectingGitProvider);
      const targetUrl = instanceUrl?.trim() || client.defaultInstanceUrl;
      const validation = await client.validateToken(token, targetUrl);
      if (!validation.isValid) {
        setGitTokenError(validation.error.message);
        return;
      }

      const secretRef = `vault:git:${connectingGitProvider}:${validation.profile.username}`;
      const dbRecord: GitAccountRecord = {
        id: `${connectingGitProvider}_${validation.profile.username}`,
        provider: connectingGitProvider,
        instanceUrl: targetUrl,
        username: validation.profile.username,
        displayName: validation.profile.displayName || accountName || validation.profile.username,
        email: validation.profile.email || null,
        avatarUrl: validation.profile.avatarUrl || null,
        authMethod: 'pat',
        scopesJson: JSON.stringify(validation.profile.scopes),
        secretRef,
        isDefault: true,
        connectedAt: Date.now(),
      };

      const saved = await service.saveGitAccount(dbRecord, token.trim());
      onGitAccountUpdated({
        id: saved.id,
        provider: connectingGitProvider,
        authMethod: 'pat',
        instanceUrl: saved.instanceUrl,
        username: saved.username,
        displayName: saved.displayName || saved.username,
        email: saved.email || undefined,
        avatarUrl: saved.avatarUrl || undefined,
        token: token.trim(),
        scopes: validation.profile.scopes,
        connectedAt: new Date(saved.connectedAt).toISOString(),
      });

      await loadAll();
      setConnectingGitProvider(null);
      setStatusMessage(`Connected ${connectingGitProvider} (@${saved.username}).`);
    } catch (err: any) {
      setGitTokenError(err?.message || 'Failed to verify Git token.');
    } finally {
      setGitValidating(false);
    }
  };

  const handleDisconnectGitAccount = async (record: GitAccountRecord) => {
    await service.deleteGitAccount(record.id);
    if (connectedGitAccount?.id === record.id) {
      onGitAccountUpdated(null);
    }
    await loadAll();
    setManagingGitRecord(null);
  };

  // --- Keybinding helpers ---
  const parsedCustomBindings: Record<string, string> = (() => {
    try {
      const obj = JSON.parse(preferences.keybindingsJson || '{}');
      return typeof obj === 'object' && obj !== null ? obj : {};
    } catch {
      return {};
    }
  })();

  const effectiveKeybindings = DEFAULT_KEYBINDINGS.map((kb) => ({
    ...kb,
    shortcut: parsedCustomBindings[kb.id] || kb.shortcut,
  }));

  useEffect(() => {
    if (!rebindingId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      if (e.key === 'Escape') {
        setRebindingId(null);
        return;
      }
      if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
      const parts: string[] = [];
      if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
      if (e.shiftKey) parts.push('Shift');
      if (e.altKey) parts.push('Alt');
      parts.push(e.key.length === 1 ? e.key.toUpperCase() : e.key);
      const combo = parts.join(' + ');

      const updatedMap = { ...parsedCustomBindings, [rebindingId]: combo };
      void updatePrefs({ keybindingsJson: JSON.stringify(updatedMap) });
      setRebindingId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [rebindingId, parsedCustomBindings]);

  // --- Clear local history ---
  const handleConfirmClearLocalHistory = async () => {
    setIsClearingHistory(true);
    try {
      await service.clearLocalHistory();
      await loadAll();
      onLocalHistoryCleared?.();
      setConfirmClearOpen(false);
      setStatusMessage('Cleared cached indexes, activity timeline, and chat history.');
    } finally {
      setIsClearingHistory(false);
    }
  };

  // Show AccessTokenModal full screen when connecting a Git account from Accounts tab
  if (connectingGitProvider) {
    return (
      <AccessTokenModal
        provider={connectingGitProvider}
        mode="settings"
        onConnect={handleConnectGitToken}
        onCancel={() => {
          setConnectingGitProvider(null);
          setGitTokenError(null);
        }}
        isValidating={gitValidating}
        serverError={gitTokenError}
        onClearError={() => setGitTokenError(null)}
        verifyHostFn={verifyHostFn}
      />
    );
  }

  const navItems: Array<{ id: SettingsTab; label: string }> = [
    { id: 'llm', label: 'LLM Providers' },
    { id: 'accounts', label: 'Accounts' },
    { id: 'voice', label: 'Voice Partner' },
    { id: 'appearance', label: 'Appearance' },
    { id: 'keybindings', label: 'Keybindings' },
    { id: 'privacy', label: 'Privacy and data' },
  ];

  const getLlmDisplayRecord = (provider: LlmProviderType) => {
    const fromDb = llmRecords.find((r) => r.provider === provider);
    if (fromDb) return fromDb;
    if (activeLlmConfig?.provider === provider) {
      return {
        id: 'session',
        provider,
        endpointUrl: activeLlmConfig.endpointUrl,
        selectedModel: activeLlmConfig.selectedModel,
        explanationModel: activeLlmConfig.explanationModel,
        voicePartnerMode: activeLlmConfig.voicePartnerMode,
        voiceSupported: activeLlmConfig.voiceSupported,
        secretRef: activeLlmConfig.apiKey ? `vault:llm:${provider}` : null,
        isDefault: true,
        lastVerifiedAt: Date.now(),
      } as LlmProviderRecord;
    }
    return null;
  };

  const getGitDisplayRecord = (provider: GitForgeType): GitAccountRecord | null => {
    const fromDb = gitRecords.find((r) => r.provider === provider);
    if (fromDb) return fromDb;
    if (connectedGitAccount?.provider === provider) {
      return {
        id: connectedGitAccount.id,
        provider,
        instanceUrl: connectedGitAccount.instanceUrl,
        username: connectedGitAccount.username,
        displayName: connectedGitAccount.displayName || null,
        email: connectedGitAccount.email || null,
        avatarUrl: connectedGitAccount.avatarUrl || null,
        authMethod: connectedGitAccount.authMethod,
        scopesJson: JSON.stringify(connectedGitAccount.scopes),
        secretRef: '',
        isDefault: true,
        connectedAt: Date.now(),
      };
    }
    return null;
  };

  const handleDownloadVoicePack = async () => {
    if (!service.downloadVoicePack) return;
    setVoicePackDownloading(true);
    setVoicePackError(null);
    setVoicePackProgress(null);

    let unlisten: (() => void) | null = null;
    try {
      if (service.onVoicePackProgress) {
        unlisten = await service.onVoicePackProgress((ev) => setVoicePackProgress(ev));
      }
      const nextStatus = await service.downloadVoicePack();
      setVoicePackStatus(nextStatus);
      onVoicePackStatusChange?.(nextStatus);
      setStatusMessage('Downloaded Piper + Whisper local neural voice pack.');
      if (nextStatus.status === 'ready') {
        void warmupNeuralVoiceWorker().catch(() => {});
      }
    } catch (err: any) {
      setVoicePackError(typeof err === 'string' ? err : err?.message || 'Voice pack download failed.');
    } finally {
      unlisten?.();
      setVoicePackDownloading(false);
    }
  };

  const handleDeleteVoicePack = async () => {
    if (!service.deleteVoicePack) return;
    setVoicePackError(null);
    try {
      disposeNeuralVoiceWorker();
      await service.deleteVoicePack();
      const nextStatus = service.getVoicePackStatus
        ? await service.getVoicePackStatus()
        : {
            status: 'missing' as const,
            rootDir: voicePackStatus?.rootDir || '',
            totalBytes: 0,
            downloadedFiles: 0,
            requiredFiles: voicePackStatus?.requiredFiles || 14,
            missingFiles: [],
            errorMessage: null,
          };
      setVoicePackStatus(nextStatus);
      onVoicePackStatusChange?.(nextStatus);
      setVoicePackProgress(null);
      setStatusMessage('Removed local neural voice pack.');
    } catch (err: any) {
      setVoicePackError(typeof err === 'string' ? err : err?.message || 'Failed removing voice pack.');
    }
  };

  const handleTestVoiceOutput = async (
    sampleText = 'Hello from Bankai. Local neural voice is active.'
  ) => {
    setVoicePackError(null);
    voiceTestEngineRef.current?.stop();

    const packReady = voicePackStatus?.status === 'ready';
    const engine = packReady
      ? createPiperTtsEngine({ isPackReady: () => true })
      : createBrowserSpeechTts();

    if (!engine.isAvailable()) {
      setVoicePackError(
        'No active voice synthesis engine available. Download the Neural Voice Pack above first.'
      );
      return;
    }

    clearVoiceTraceHistory();
    setVoiceTraceLines([]);
    voiceTestEngineRef.current = engine;
    setVoiceTesting(true);
    setMicTestState(null);
    setVoiceTestState(
      packReady
        ? 'Synthesizing Piper voice sample...'
        : 'Speaking browser speech sample...'
    );

    let playbackFailed = false;
    await engine.speak(sampleText, {
      outputDeviceId: preferences.audioOutputDevice,
      onStage: (stage) => setVoiceTestState(stage),
      onStart: () => {
        setVoiceTestState(
          packReady ? 'Playing Piper sample...' : 'Playing browser speech sample...'
        );
      },
      onEnd: () => {
        setVoiceTesting(false);
        if (!playbackFailed) {
          setVoiceTestState('Voice output playback completed.');
        }
      },
      onError: (msg) => {
        playbackFailed = true;
        setVoiceTesting(false);
        setVoiceTestState(null);
        setVoicePackError(msg);
      },
    });
  };

  const handleTestMicrophone = async () => {
    setVoicePackError(null);
    setSampleTranscript(null);
    setRecordedMicSample(null);

    if (micTesting) {
      micTestHandleRef.current?.stop();
      micTestHandleRef.current = null;
      if (micTestTimerRef.current !== null) {
        clearTimeout(micTestTimerRef.current);
        micTestTimerRef.current = null;
      }
      setMicTesting(false);
      setMicTestLevel(0);
      setMicTestState(null);
      return;
    }

    if (isTauriRuntime()) {
      try {
        setMicTesting(true);
        setMicTestState('Recording 2.5s via PulseAudio...');
        const res = await backendApi.recordNativeMicSample(2500, preferences.audioInputDevice);
        setMicTesting(false);
        const kb = (res.byteCount / 1024).toFixed(1);
        const peakPct = Math.round(res.peakRms * 100);
        setMicTestLevel(Math.min(1, res.peakRms * 2.5));

        if (res.peakRms < 0.002) {
          setMicTestState(null);
          setVoicePackError(
            `Recorded ${kb} KB of silence (0% peak). Unmute or check your Windows microphone input.`
          );
          return;
        }

        setRecordedMicSample(res);
        setMicTestState(`Captured ${kb} KB · Peak ${peakPct}%`);
        return;
      } catch (nativeErr: unknown) {
        setMicTesting(false);
        const msg = nativeErr instanceof Error ? nativeErr.message : String(nativeErr);
        if (!msg.includes('NATIVE_CAPTURE_UNAVAILABLE')) {
          setMicTestState(null);
          setVoicePackError(msg);
          return;
        }
      }
    }

    try {
      micPeakRmsRef.current = 0;
      setMicTestState('Listening for 2.5 seconds...');
      const handle = await startMicStream(preferences.audioInputDevice, (lvl) => {
        if (lvl > micPeakRmsRef.current) micPeakRmsRef.current = lvl;
        setMicTestLevel(lvl);
      });
      micTestHandleRef.current = handle;
      setMicTesting(true);
      micTestTimerRef.current = setTimeout(() => {
        handle.stop();
        micTestHandleRef.current = null;
        micTestTimerRef.current = null;
        setMicTesting(false);
        const peakPct = Math.round(micPeakRmsRef.current * 100);
        if (micPeakRmsRef.current < 0.002) {
          setMicTestState(null);
          setVoicePackError('No audio signal detected on microphone (0% peak). Check mute/permissions.');
        } else {
          setMicTestState(`Microphone audio detected · Peak ${peakPct}%`);
        }
      }, 2500);
    } catch (err: any) {
      setMicTesting(false);
      setMicTestLevel(0);
      setMicTestState(null);
      setVoicePackError(
        err?.message ||
          'Microphone permission or device error. On Linux/WSL verify PulseAudio audio input.'
      );
    }
  };

  const handlePlayRecordedSample = async () => {
    if (!recordedMicSample) return;
    setVoicePackError(null);
    try {
      await backendApi.playNativeWavBytes(recordedMicSample.wavBytes);
    } catch (err: unknown) {
      setVoicePackError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleTranscribeRecordedSample = async () => {
    if (!recordedMicSample) return;
    setVoicePackError(null);
    setVoiceTestState(null);
    setTranscribingSample(true);
    setSampleTranscript(null);
    try {
      const txt = await transcribeWithWhisperWorker(
        new Float32Array(recordedMicSample.pcm16k),
        (stage) => setMicTestState(stage)
      );
      setSampleTranscript(txt || '[No words recognized — try speaking louder closer to mic]');
      setMicTestState(`Whisper finished (${(recordedMicSample.byteCount / 1024).toFixed(1)} KB analyzed)`);
    } catch (err: unknown) {
      setMicTestState(null);
      setVoicePackError(err instanceof Error ? err.message : String(err));
    } finally {
      setTranscribingSample(false);
    }
  };

  const handleActivateLlmRecord = async (rec: LlmProviderRecord) => {
    const saved = await service.saveLlmProvider({ ...rec, isDefault: true }, '');
    let decryptedKey = activeLlmConfig?.provider === rec.provider ? activeLlmConfig.apiKey : '';
    if (!decryptedKey && rec.secretRef && isTauriRuntime()) {
      decryptedKey = (await backendApi.getSecret(rec.secretRef).catch(() => null)) || '';
    }
    onLlmConfigUpdated({
      provider: saved.provider,
      endpointUrl: saved.endpointUrl,
      apiKey: decryptedKey,
      selectedModel: saved.selectedModel,
      explanationModel: saved.explanationModel,
      voicePartnerMode: saved.voicePartnerMode,
      voiceSupported: saved.voiceSupported,
    });
    await loadAll();
    setStatusMessage(`Active LLM switched to ${saved.provider} (${saved.selectedModel}).`);
  };

  const openAudioConfigure = async () => {
    setShowAudioDevicesModal(true);
    const { inputs, outputs } = await enumerateAudioDevices();
    setEnumeratedInputs(inputs);
    setEnumeratedOutputs(outputs);
  };

  return (
    <div className="flex h-screen w-screen bg-app-bg text-text-primary overflow-hidden select-none">
      {/* Left Navigation Sidebar */}
      <aside className="w-52 sm:w-64 bg-app-sidebar border-r border-app-border flex flex-col justify-between p-4 shrink-0 overflow-y-auto">
        <div>
          <button
            type="button"
            onClick={onBack}
            className="flex items-center gap-2 px-2 py-1.5 text-xs text-text-secondary hover:text-text-primary transition-colors mb-6 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{backLabel}</span>
          </button>

          <nav aria-label="Settings navigation" className="space-y-1">
            {navItems.map((item) => {
              const isSelected = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setStatusMessage(null);
                  }}
                  className={`w-full px-3.5 py-2.5 rounded-lg text-left text-sm font-medium transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#4b7beb] text-white shadow'
                      : 'text-text-secondary hover:text-text-primary hover:bg-app-surface'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Branding: Bankai + Logo */}
        <div className="px-2 pt-4 border-t border-app-border">
          <div className="flex items-center gap-2 mb-0.5">
            <span className="text-sm font-bold text-text-primary tracking-tight">Bankai</span>
            <BankaiLogo className="w-4 h-4 text-[#598cf2]" />
          </div>
          <p className="text-xs text-text-muted">Contribution Environment</p>
        </div>
      </aside>

      {/* Main Content Column */}
      <div className="flex-1 flex flex-col overflow-hidden">
        <header className="h-12 px-8 sm:px-12 border-b border-app-border flex items-center justify-between shrink-0">
          <h1 className="text-sm font-semibold text-text-primary">Settings</h1>
          {statusMessage && (
            <span className="text-xs text-emerald-400 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {statusMessage}
            </span>
          )}
        </header>

        <main className="flex-1 overflow-y-auto px-8 sm:px-12 py-8">
          <div className="max-w-3xl space-y-6">
            {/* TAB 1: LLM PROVIDERS */}
            {activeTab === 'llm' && (
              <>
                <div>
                  <h2 className="text-2xl font-bold text-text-primary">LLM Providers</h2>
                  <p className="text-sm text-text-muted mt-1">
                    API keys stay encrypted on this machine. Assign models to explanation and voice roles.
                  </p>
                </div>

                <div className="space-y-4">
                  {(
                    [
                      { id: 'anthropic' as LlmProviderType, title: 'Anthropic (Claude)' },
                      { id: 'openai' as LlmProviderType, title: 'OpenAI' },
                      { id: 'gemini' as LlmProviderType, title: 'Google (Gemini)' },
                      { id: 'ollama' as LlmProviderType, title: 'Local (Ollama)' },
                      { id: 'custom' as LlmProviderType, title: 'Custom endpoint' },
                    ] as const
                  ).map((item) => {
                    const rec = getLlmDisplayRecord(item.id);
                    const isActiveDefault =
                      activeLlmConfig?.provider === item.id || (!activeLlmConfig && Boolean(rec?.isDefault));
                    return (
                      <div
                        key={item.id}
                        className="p-5 rounded-xl bg-app-surface border border-app-border flex items-center justify-between gap-4"
                      >
                        <div>
                          <h3 className="text-base font-semibold text-text-primary">{item.title}</h3>
                          {rec ? (
                            <>
                              <p className="text-xs text-text-secondary mt-1">
                                Model: <span className="font-mono text-text-primary">{rec.selectedModel}</span> · Roles:{' '}
                                {rec.voiceSupported ? 'Explanation, Voice' : 'Explanation'}
                              </p>
                              <p className="text-xs text-emerald-400 mt-1 flex items-center gap-1.5">
                                <span>Connected</span>
                                {isActiveDefault && <span>· Active</span>}
                              </p>
                            </>
                          ) : (
                            <>
                              <p className="text-xs text-text-muted mt-1">
                                {item.id === 'ollama'
                                  ? 'localhost:11434 · Optional offline runner'
                                  : 'Model: Not configured · Roles: Not assigned'}
                              </p>
                              <p className="text-xs text-text-muted mt-1">Not connected</p>
                            </>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {rec && !isActiveDefault && rec.id && (
                            <button
                              type="button"
                              onClick={() => void handleActivateLlmRecord(rec)}
                              className="px-3 py-2 rounded-lg bg-[#4b7beb]/15 hover:bg-[#4b7beb]/25 border border-[#598cf2]/40 text-xs font-medium text-[#598cf2] cursor-pointer"
                            >
                              Set Active
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openLlmEditor(item.id)}
                            className="px-4 py-2 rounded-lg bg-app-elevated hover:bg-app-elevated border border-app-border text-xs font-medium text-text-primary cursor-pointer"
                          >
                            {rec ? 'Edit' : 'Add'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="pt-4 space-y-3">
                  <div>
                    <h4 className="text-sm font-bold text-text-primary">Your keys, your control</h4>
                    <p className="text-xs text-text-muted mt-1">
                      Cloud LLM calls are explicit and user-keyed. Local models can be used offline.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('appearance')}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-app-surface hover:bg-app-elevated border border-app-border text-xs font-medium text-text-primary cursor-pointer"
                  >
                    <span>Appearance settings</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </>
            )}

            {/* TAB 2: ACCOUNTS */}
            {activeTab === 'accounts' && (
              <>
                <div>
                  <h2 className="text-2xl font-bold text-text-primary">Accounts</h2>
                  <p className="text-sm text-text-muted mt-1">
                    Manage the accounts used to access repositories and publish your contributions.
                  </p>
                </div>

                <div className="space-y-4">
                  {(
                    [
                      { id: 'github' as GitForgeType, title: 'GitHub' },
                      { id: 'gitlab' as GitForgeType, title: 'GitLab' },
                      { id: 'forgejo' as GitForgeType, title: 'Forgejo / Gitea' },
                    ] as const
                  ).map((item) => {
                    const rec = getGitDisplayRecord(item.id);
                    return (
                      <div
                        key={item.id}
                        className="p-5 rounded-xl bg-app-surface border border-app-border flex items-center justify-between gap-4"
                      >
                        <div>
                          <h3 className="text-base font-semibold text-text-primary">{item.title}</h3>
                          {rec ? (
                            <>
                              <p className="text-xs text-text-secondary mt-1">
                                Connected account (@{rec.username}
                                {rec.instanceUrl
                                  ? ` · ${rec.instanceUrl.replace(/^https?:\/\//i, '')}`
                                  : ''}
                                ) · Repository access enabled
                              </p>
                              <p className="text-xs text-emerald-400 mt-1">Connected</p>
                            </>
                          ) : (
                            <p className="text-xs text-text-muted mt-1">
                              Connect an account to open and contribute to {item.title} repositories.
                            </p>
                          )}
                        </div>

                        {rec ? (
                          <button
                            type="button"
                            onClick={() => setManagingGitRecord(rec)}
                            className="px-4 py-2 rounded-lg bg-app-elevated hover:bg-app-elevated border border-app-border text-xs font-medium text-text-primary cursor-pointer shrink-0"
                          >
                            Manage
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConnectingGitProvider(item.id)}
                            className="px-4 py-2 rounded-lg bg-app-elevated hover:bg-app-elevated border border-app-border text-xs font-medium text-text-primary cursor-pointer shrink-0"
                          >
                            Connect
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="pt-4 space-y-3">
                  <div>
                    <h4 className="text-sm font-bold text-text-primary">Repository permissions</h4>
                    <p className="text-xs text-text-muted mt-1">
                      Bankai requests repository access only when you connect an account. Review permissions before authorizing a provider.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowPermissionsModal(true)}
                    className="px-4 py-2.5 rounded-lg bg-app-surface hover:bg-app-elevated border border-app-border text-xs font-medium text-text-primary cursor-pointer"
                  >
                    Review access
                  </button>
                </div>
              </>
            )}

            {/* TAB 3: VOICE PARTNER */}
            {activeTab === 'voice' && (
              <>
                <div>
                  <h2 className="text-2xl font-bold text-text-primary">Voice Partner</h2>
                  <p className="text-sm text-text-muted mt-1">
                    Choose how your partner speaks, listens, and guides you through the repository.
                  </p>
                </div>

                <div className="space-y-4">
                  <div className="p-5 rounded-xl bg-app-surface border border-app-border flex items-center justify-between gap-4">
                    <div>
                      <h3 className="text-base font-semibold text-text-primary">Partner styles</h3>
                      <p className="text-xs text-text-muted mt-1">
                        Teach, Critical, and Peer · Active: <span className="text-text-primary capitalize">{preferences.partnerDefaultMode}</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowStyleModal(true)}
                      className="px-4 py-2 rounded-lg bg-app-elevated hover:bg-app-elevated border border-app-border text-xs font-medium text-text-primary cursor-pointer"
                    >
                      Choose
                    </button>
                  </div>

                  <div className="p-5 rounded-xl bg-app-surface border border-app-border flex items-center justify-between gap-4">
                    <div>
                      <h3 className="text-base font-semibold text-text-primary">Audio devices &amp; voice mode</h3>
                      <p className="text-xs text-text-muted mt-1">
                        Input: {preferences.audioInputDevice} · Output: {preferences.audioOutputDevice} · Mode:{' '}
                        {preferences.voiceGuidanceEnabled ? 'Voice guidance' : 'Text only'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <select
                        aria-label="Voice mode preference"
                        value={
                          !preferences.voiceGuidanceEnabled
                            ? 'text-only'
                            : (() => {
                                try {
                                  return localStorage.getItem('bankai.voiceMode') || 'guidance';
                                } catch {
                                  return 'guidance';
                                }
                              })()
                        }
                        onChange={(e) => {
                          const mode = e.target.value as 'guidance' | 'push-to-talk' | 'text-only';
                          try {
                            localStorage.setItem('bankai.voiceMode', mode);
                          } catch {
                            // Ignore restricted storage
                          }
                          void updatePrefs({ voiceGuidanceEnabled: mode !== 'text-only' });
                        }}
                        style={{
                          color: preferences.theme === 'light' ? '#111827' : '#f8f9fa',
                          backgroundColor: preferences.theme === 'light' ? '#ffffff' : '#14171f',
                        }}
                        className="px-3 py-2 rounded-lg border border-app-border text-xs font-medium cursor-pointer"
                      >
                        <option value="guidance">Continuous Guidance</option>
                        <option value="push-to-talk">Push-to-talk</option>
                        <option value="text-only">Text only</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => void openAudioConfigure()}
                        className="px-4 py-2 rounded-lg bg-app-elevated hover:bg-app-elevated border border-app-border text-xs font-medium text-text-primary cursor-pointer"
                      >
                        Configure
                      </button>
                    </div>
                  </div>

                  <div className="p-5 rounded-xl bg-app-surface border border-app-border flex items-center justify-between gap-4">
                    <div>
                      <h3 className="text-base font-semibold text-text-primary">Activation shortcut</h3>
                      <p className="text-xs text-text-muted mt-1">
                        Push to talk: {preferences.pushToTalkShortcut} ·{' '}
                        {preferences.micOffByDefault ? 'Microphone off by default' : 'Microphone armed'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowShortcutModal(true)}
                      className="px-4 py-2 rounded-lg bg-app-elevated hover:bg-app-elevated border border-app-border text-xs font-medium text-text-primary cursor-pointer"
                    >
                      Edit
                    </button>
                  </div>

                  <div className="p-5 rounded-xl bg-app-surface border border-app-border space-y-3">
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <h3 className="text-base font-semibold text-text-primary">
                          Local Neural Voice Pack (Piper + Whisper)
                        </h3>
                        <p className="text-xs text-text-muted mt-1">
                          Status:{' '}
                          <span className="font-medium text-text-primary">
                            {voicePackDownloading
                              ? 'Downloading...'
                              : voicePackStatus?.status === 'ready'
                              ? `Ready (Piper + Whisper · ${(
                                  voicePackStatus.totalBytes /
                                  (1024 * 1024)
                                ).toFixed(1)} MB)`
                              : voicePackStatus?.status === 'partial'
                              ? `Partial (${voicePackStatus.downloadedFiles}/${voicePackStatus.requiredFiles} files)`
                              : voicePackStatus?.status === 'corrupt'
                              ? 'Corrupt cache'
                              : 'Not downloaded (using browser speech fallback)'}
                          </span>
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {voicePackStatus?.status === 'ready' ? (
                          <button
                            type="button"
                            onClick={() => void handleDeleteVoicePack()}
                            disabled={voicePackDownloading}
                            className="px-4 py-2 rounded-lg bg-app-elevated hover:bg-rose-950/50 border border-app-border hover:border-rose-500/40 text-xs font-medium text-text-secondary hover:text-rose-300 cursor-pointer disabled:opacity-50"
                          >
                            Remove pack
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleDownloadVoicePack()}
                            disabled={voicePackDownloading}
                            className="px-4 py-2 rounded-lg bg-[#4b7beb] hover:bg-[#3d6bd6] text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
                          >
                            {voicePackDownloading
                              ? 'Downloading...'
                              : voicePackStatus?.status === 'partial' ||
                                voicePackStatus?.status === 'corrupt'
                              ? 'Repair / Re-download'
                              : 'Download Voice Pack'}
                          </button>
                        )}
                      </div>
                    </div>

                    {voicePackDownloading && voicePackProgress && (
                      <div className="space-y-1.5 pt-1">
                        <div className="flex items-center justify-between text-[11px] text-text-muted">
                          <span className="truncate font-mono">{voicePackProgress.currentFile || 'Preparing...'}</span>
                          <span>
                            {voicePackProgress.filesCompleted}/{voicePackProgress.totalFiles} files
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-app-editor overflow-hidden">
                          <div
                            className="h-full bg-[#4b7beb] transition-all"
                            style={{
                              width: `${
                                voicePackProgress.totalFiles > 0
                                  ? Math.min(
                                      100,
                                      Math.round(
                                        (voicePackProgress.filesCompleted /
                                          voicePackProgress.totalFiles) *
                                          100
                                      )
                                    )
                                  : 10
                              }%`,
                            }}
                          />
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => void handleTestVoiceOutput()}
                        disabled={voicePackDownloading || voiceTesting}
                        className="px-3 py-1.5 rounded-lg bg-app-editor hover:bg-app-elevated border border-app-border text-xs font-medium text-text-primary cursor-pointer disabled:opacity-50"
                      >
                        {voiceTesting ? 'Testing Voice...' : 'Test Voice Output'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleTestMicrophone()}
                        disabled={voicePackDownloading}
                        className="px-3 py-1.5 rounded-lg bg-app-editor hover:bg-app-elevated border border-app-border text-xs font-medium text-text-primary cursor-pointer disabled:opacity-50"
                      >
                        {micTesting ? 'Stop Mic Test' : 'Test Microphone'}
                      </button>
                      {recordedMicSample && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handlePlayRecordedSample()}
                            className="px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-xs font-medium text-emerald-300 cursor-pointer"
                          >
                            Play Recorded Clip
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleTranscribeRecordedSample()}
                            disabled={transcribingSample || voicePackStatus?.status !== 'ready'}
                            className="px-3 py-1.5 rounded-lg bg-[#4b7beb]/15 hover:bg-[#4b7beb]/25 border border-[#598cf2]/40 text-xs font-medium text-[#598cf2] cursor-pointer disabled:opacity-50"
                          >
                            {transcribingSample ? 'Transcribing...' : 'Transcribe Sample'}
                          </button>
                        </>
                      )}
                      {voiceTestState && (
                        <span className="text-xs text-emerald-400">{voiceTestState}</span>
                      )}
                      {micTestState && (
                        <span className="text-xs text-[#598cf2]">
                          {micTestState}
                          {micTesting ? ` (${Math.round(micTestLevel * 100)}%)` : ''}
                        </span>
                      )}
                    </div>

                    {sampleTranscript && (
                      <div className="p-2.5 rounded-lg bg-app-editor border border-app-border text-xs text-text-primary">
                        <span className="text-text-muted">Whisper heard: </span>
                        <span className="font-medium">{sampleTranscript}</span>
                      </div>
                    )}

                    {(voicePackError || voicePackStatus?.errorMessage) && (
                      <p
                        role="alert"
                        className={`text-xs ${
                          preferences.theme === 'light' ? 'text-black font-medium' : 'text-rose-300'
                        }`}
                      >
                        {voicePackError || voicePackStatus?.errorMessage}
                      </p>
                    )}

                    {voiceTraceLines.length > 0 && (
                      <div className="p-2.5 rounded-lg bg-app-editor border border-app-border space-y-1">
                        <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-text-muted">
                          <span>Voice Trace Log</span>
                          <button
                            type="button"
                            onClick={() => {
                              clearVoiceTraceHistory();
                              setVoiceTraceLines([]);
                            }}
                            className="hover:text-text-primary cursor-pointer"
                          >
                            Clear
                          </button>
                        </div>
                        <pre className="max-h-36 overflow-y-auto text-[11px] font-mono text-text-secondary whitespace-pre-wrap select-text">
                          {voiceTraceLines.join('\n')}
                        </pre>
                      </div>
                    )}
                  </div>
                </div>

                <div className="pt-2 space-y-2">
                  <button
                    type="button"
                    onClick={onTryVoicePartner}
                    className="px-5 py-2.5 rounded-lg bg-[#4b7beb] hover:bg-[#3d6bd6] text-xs font-semibold text-white shadow cursor-pointer"
                  >
                    Try Voice Partner
                  </button>
                  <p className="text-xs text-text-muted">
                    Voice starts only when you turn on the microphone.
                  </p>
                </div>
              </>
            )}

            {/* TAB 4: APPEARANCE */}
            {activeTab === 'appearance' && (
              <>
                <div>
                  <h2 className="text-2xl font-bold text-text-primary">Appearance</h2>
                  <p className="text-sm text-text-muted mt-1">
                    Personalize the editor without changing your repository or contribution profile.
                  </p>
                </div>

                <div className="space-y-5">
                  <div>
                    <h3 className="text-sm font-bold text-text-primary mb-2.5">Color theme</h3>
                    <div className="flex items-center gap-3">
                      {(['dark', 'light'] as const).map((themeOpt) => (
                        <button
                          key={themeOpt}
                          type="button"
                          onClick={() => void updatePrefs({ theme: themeOpt })}
                          className={`px-5 py-2 rounded-lg text-xs font-semibold capitalize border transition-colors cursor-pointer ${
                            preferences.theme === themeOpt
                              ? 'bg-[#4b7beb] border-[#4b7beb] text-white'
                              : 'bg-app-surface border-app-border text-text-secondary hover:border-[#4e5d78]'
                          }`}
                        >
                          {themeOpt}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="p-5 rounded-xl bg-app-surface border border-app-border space-y-3">
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <h3 className="text-base font-semibold text-text-primary">Editor font size</h3>
                        <p className="text-xs text-text-muted mt-1">
                          {preferences.editorFontSize} px · Applies to code and terminal text
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setEditingFontSize((p) => !p)}
                        className="px-4 py-2 rounded-lg bg-app-elevated hover:bg-app-elevated border border-app-border text-xs font-medium text-text-primary cursor-pointer"
                      >
                        Change
                      </button>
                    </div>

                    {editingFontSize && (
                      <div className="flex items-center gap-2 pt-2 border-t border-app-border">
                        {[12, 13, 14, 16, 18].map((sz) => (
                          <button
                            key={sz}
                            type="button"
                            onClick={() => {
                              void updatePrefs({ editorFontSize: sz });
                              setEditingFontSize(false);
                            }}
                            className={`px-3 py-1 rounded text-xs font-mono cursor-pointer ${
                              preferences.editorFontSize === sz
                                ? 'bg-[#4b7beb] text-white'
                                : 'bg-app-editor text-text-secondary hover:text-text-primary'
                            }`}
                          >
                            {sz} px
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="p-5 rounded-xl bg-app-surface border border-app-border flex items-center justify-between gap-4">
                    <div>
                      <h3 className="text-base font-semibold text-text-primary">Interface density</h3>
                      <p className="text-xs text-text-muted mt-1 capitalize">
                        {preferences.interfaceDensity} ·{' '}
                        {preferences.interfaceDensity === 'comfortable'
                          ? 'Balanced spacing for everyday use'
                          : 'Compact higher-density rows'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void updatePrefs({
                          interfaceDensity:
                            preferences.interfaceDensity === 'comfortable'
                              ? 'compact'
                              : 'comfortable',
                        })
                      }
                      className="px-4 py-2 rounded-lg bg-app-elevated hover:bg-app-elevated border border-app-border text-xs font-medium text-text-primary cursor-pointer"
                    >
                      Change
                    </button>
                  </div>

                  <div className="p-5 rounded-xl bg-app-surface border border-app-border flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <h3 className="text-base font-semibold text-text-primary">Interface scale</h3>
                      <p className="text-xs text-text-muted mt-1">
                        {Math.round(uiScale * 100)}% · Overall UI zoom across windows (Ctrl+= / Ctrl+- / Ctrl+0)
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {UI_SCALE_OPTIONS.map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => setUiScale(applyUiScale(opt))}
                          className={`px-3 py-1.5 rounded-lg text-xs font-mono border transition-colors cursor-pointer ${
                            Math.abs(uiScale - opt) < 0.01
                              ? 'bg-[#4b7beb] border-[#4b7beb] text-white'
                              : 'bg-app-editor border-app-border text-text-secondary hover:text-text-primary'
                          }`}
                        >
                          {Math.round(opt * 100)}%
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <p className="text-xs text-text-muted mb-2">Preview</p>
                    <pre
                      style={{ fontSize: `${preferences.editorFontSize}px` }}
                      className={`p-4 rounded-xl border font-mono leading-relaxed overflow-x-auto ${
                        preferences.theme === 'light'
                          ? 'bg-white text-slate-900 border-slate-300'
                          : 'bg-app-editor text-text-primary border-app-border'
                      }`}
                    >
                      {`143  CAmount CalculatePackageFee(const Package& package) {\n144    if (package.empty()) return 0;\n145  }`}
                    </pre>
                  </div>
                </div>
              </>
            )}

            {/* TAB 5: KEYBINDINGS */}
            {activeTab === 'keybindings' && (
              <>
                <div>
                  <h2 className="text-2xl font-bold text-text-primary">Keybindings</h2>
                  <p className="text-sm text-text-muted mt-1">
                    Use familiar shortcuts to move through your workspace. Click any row to rebind.
                  </p>
                </div>

                <input
                  type="text"
                  value={keybindingSearch}
                  onChange={(e) => setKeybindingSearch(e.target.value)}
                  placeholder="Search keybindings..."
                  className="w-full px-4 py-2.5 rounded-xl bg-app-surface border border-app-border text-sm text-text-primary placeholder-text-muted focus:outline-none focus:border-[#598cf2]"
                />

                <div className="rounded-xl bg-app-surface border border-app-border divide-y divide-app-border">
                  {effectiveKeybindings
                    .filter(
                      (kb) =>
                        !keybindingSearch.trim() ||
                        kb.label.toLowerCase().includes(keybindingSearch.toLowerCase()) ||
                        kb.shortcut.toLowerCase().includes(keybindingSearch.toLowerCase())
                    )
                    .map((kb) => (
                      <button
                        key={kb.id}
                        type="button"
                        onClick={() => setRebindingId(kb.id)}
                        className="w-full px-5 py-3 flex items-center justify-between text-xs sm:text-sm hover:bg-app-elevated transition-colors cursor-pointer"
                      >
                        <span className="text-text-primary">{kb.label}</span>
                        <span className="font-mono text-text-secondary">
                          {rebindingId === kb.id ? 'Press new key combo (Esc to cancel)...' : kb.shortcut}
                        </span>
                      </button>
                    ))}
                </div>

                <button
                  type="button"
                  onClick={() => void updatePrefs({ keybindingsJson: '{}' })}
                  className="px-4 py-2 rounded-lg bg-app-surface hover:bg-app-elevated border border-app-border text-xs font-medium text-text-primary cursor-pointer"
                >
                  Reset to defaults
                </button>
              </>
            )}

            {/* TAB 6: PRIVACY AND DATA */}
            {activeTab === 'privacy' && (
              <>
                <div>
                  <h2 className="text-2xl font-bold text-text-primary">Privacy and data</h2>
                  <p className="text-sm text-text-muted mt-1">
                    Control what leaves this device. Your source code and conversations are never sent silently.
                  </p>
                </div>

                <div className="space-y-4">
                  <div className="p-5 rounded-xl bg-app-surface border border-app-border flex items-center justify-between gap-4">
                    <div>
                      <h3 className="text-base font-semibold text-text-primary">Telemetry</h3>
                      <p className="text-xs text-text-muted mt-1">
                        No silent telemetry of source code or conversations.
                      </p>
                      <p className="text-xs text-emerald-400 mt-1">Off</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPrivacyModal('telemetry')}
                      className="px-4 py-2 rounded-lg bg-app-elevated hover:bg-app-elevated border border-app-border text-xs font-medium text-text-primary cursor-pointer"
                    >
                      Review
                    </button>
                  </div>

                  <div className="p-5 rounded-xl bg-app-surface border border-app-border flex items-center justify-between gap-4">
                    <div>
                      <h3 className="text-base font-semibold text-text-primary">Cloud model requests</h3>
                      <p className="text-xs text-text-muted mt-1">
                        Always explicit, using the API key you provide.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPrivacyModal('cloud')}
                      className="px-4 py-2 rounded-lg bg-app-elevated hover:bg-app-elevated border border-app-border text-xs font-medium text-text-primary cursor-pointer"
                    >
                      Review
                    </button>
                  </div>

                  <div className="p-5 rounded-xl bg-app-surface border border-app-border flex items-center justify-between gap-4">
                    <div>
                      <h3 className="text-base font-semibold text-text-primary">Local data</h3>
                      <p className="text-xs text-text-muted mt-1">
                        Repository indexes and session history are stored on this device.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        void loadAll();
                        setPrivacyModal('local');
                      }}
                      className="px-4 py-2 rounded-lg bg-app-elevated hover:bg-app-elevated border border-app-border text-xs font-medium text-text-primary cursor-pointer"
                    >
                      Manage
                    </button>
                  </div>
                </div>

                <div className="pt-4 space-y-3">
                  <div>
                    <h4 className="text-sm font-bold text-text-primary">You stay in control</h4>
                    <p className="text-xs text-text-muted mt-1">
                      Clearing local data never deletes your repositories or source files.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setConfirmClearOpen(true)}
                    className="px-4 py-2.5 rounded-lg bg-app-surface hover:bg-rose-950/50 border border-app-border hover:border-rose-700/70 text-xs font-medium text-text-primary hover:text-rose-300 cursor-pointer"
                  >
                    Clear local history...
                  </button>
                </div>
              </>
            )}

            <p className="pt-6 text-xs text-text-muted">
              Changes apply to this device unless stated otherwise.
            </p>
          </div>
        </main>
      </div>

      {/* MODALS */}
      {/* 1. Edit / Add LLM Provider Modal */}
      {editingLlm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Configure LLM Provider"
        >
          <div className="w-full max-w-lg bg-app-surface border border-app-border rounded-2xl p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold capitalize">Configure {editingLlm}</h3>
              <button
                type="button"
                onClick={() => setEditingLlm(null)}
                className="p-1 text-text-muted hover:text-text-primary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label
                htmlFor="llm-endpoint-input"
                className="block text-xs font-semibold uppercase tracking-wider text-text-muted mb-1.5"
              >
                Endpoint URL
              </label>
              <input
                id="llm-endpoint-input"
                type="text"
                value={llmEndpointInput}
                onChange={(e) => setLlmEndpointInput(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-app-editor border border-app-border text-sm font-mono text-text-primary"
              />
            </div>

            {editingLlm !== 'ollama' && (
              <div>
                <label
                  htmlFor="llm-api-key-input"
                  className="block text-xs font-semibold uppercase tracking-wider text-text-muted mb-1.5"
                >
                  API Key
                </label>
                <div className="relative flex items-center">
                  <input
                    id="llm-api-key-input"
                    type={llmShowSecret ? 'text' : 'password'}
                    value={llmApiKeyInput}
                    onChange={(e) => setLlmApiKeyInput(e.target.value)}
                    placeholder="Paste live API key"
                    className="w-full pl-3.5 pr-10 py-2.5 rounded-xl bg-app-editor border border-app-border text-sm font-mono text-text-primary"
                  />
                  <button
                    type="button"
                    aria-label="Toggle API key visibility"
                    onClick={() => setLlmShowSecret((p) => !p)}
                    className="absolute right-3 text-text-muted hover:text-text-primary cursor-pointer"
                  >
                    {llmShowSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => void handleTestAndLoadLlmModels()}
                disabled={llmTesting}
                className="px-4 py-2 rounded-lg bg-app-elevated hover:bg-app-elevated border border-app-border text-xs font-medium flex items-center gap-2 cursor-pointer"
              >
                {llmTesting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Verify &amp; Fetch Models</span>
              </button>
            </div>

            {llmModels.length > 0 && (
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-text-muted mb-1.5">
                  Model
                </label>
                <div className="relative">
                  <select
                    aria-label="Select verified LLM model"
                    value={llmSelectedModel}
                    onChange={(e) => setLlmSelectedModel(e.target.value)}
                    style={{
                      color: preferences.theme === 'light' ? '#111827' : '#f8f9fa',
                      backgroundColor: preferences.theme === 'light' ? '#ffffff' : '#14171f',
                    }}
                    className={`w-full pl-3.5 pr-9 py-2.5 rounded-xl border border-app-border text-sm font-mono appearance-none focus:outline-none focus:border-[#598cf2] cursor-pointer ${
                      preferences.theme === 'light'
                        ? 'bg-white text-black'
                        : 'bg-app-editor text-text-primary'
                    }`}
                  >
                    {llmModels.map((m) => (
                      <option
                        key={m.id}
                        value={m.id}
                        style={{
                          color: preferences.theme === 'light' ? '#111827' : '#f8f9fa',
                          backgroundColor: preferences.theme === 'light' ? '#ffffff' : '#14171f',
                        }}
                      >
                        {m.name || m.id}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-4 h-4 text-text-muted absolute right-3 top-3 pointer-events-none" />
                </div>
              </div>
            )}

            {llmError && (
              <div
                role="alert"
                className={`p-3 rounded-xl border flex items-center gap-2 text-xs ${
                  preferences.theme === 'light'
                    ? 'bg-rose-50 border-rose-300 text-black'
                    : 'bg-rose-950/40 border-rose-800/60 text-rose-200'
                }`}
              >
                <AlertCircle
                  className={`w-4 h-4 shrink-0 ${
                    preferences.theme === 'light' ? 'text-rose-600' : 'text-rose-300'
                  }`}
                />
                <span>{llmError}</span>
              </div>
            )}

            <div className="pt-2 flex items-center justify-between">
              {getLlmDisplayRecord(editingLlm) ? (
                <button
                  type="button"
                  onClick={() => {
                    const rec = getLlmDisplayRecord(editingLlm);
                    if (rec) void handleRemoveLlmProvider(rec);
                  }}
                  className={`px-3 py-2 rounded-lg text-xs cursor-pointer ${
                    preferences.theme === 'light'
                      ? 'text-rose-700 hover:bg-rose-50'
                      : 'text-rose-400 hover:bg-rose-950/40'
                  }`}
                >
                  Disconnect
                </button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingLlm(null)}
                  disabled={llmSaving}
                  className="px-4 py-2 rounded-lg bg-app-editor text-xs text-text-primary cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveLlmConfig()}
                  disabled={llmSaving || llmTesting}
                  className="px-5 py-2 rounded-lg bg-[#4b7beb] hover:bg-[#3d6bd6] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {llmSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{llmSaving ? 'Saving...' : 'Save'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2. Manage Git Account Modal */}
      {managingGitRecord && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Manage Git Account"
        >
          <div className="w-full max-w-md bg-app-surface border border-app-border rounded-2xl p-6 shadow-2xl space-y-4 text-xs sm:text-sm">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold capitalize">Manage {managingGitRecord.provider}</h3>
              <button
                type="button"
                onClick={() => setManagingGitRecord(null)}
                className="p-1 text-text-muted hover:text-text-primary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1 text-text-secondary">
              <p>Username: @{managingGitRecord.username}</p>
              <p className="font-mono text-xs text-text-muted">
                Instance: {managingGitRecord.instanceUrl}
              </p>
              <p className="text-xs text-text-muted">
                Auth method: {managingGitRecord.authMethod.toUpperCase()}
              </p>
            </div>
            <div className="flex items-center justify-between pt-3 border-t border-app-border">
              <button
                type="button"
                onClick={() => void handleDisconnectGitAccount(managingGitRecord)}
                className="px-4 py-2 rounded-lg bg-rose-950/60 border border-rose-800 text-rose-300 text-xs font-semibold cursor-pointer"
              >
                Disconnect Account
              </button>
              <button
                type="button"
                onClick={() => setManagingGitRecord(null)}
                className="px-4 py-2 rounded-lg bg-app-elevated text-xs cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3. Permissions Modal */}
      {showPermissionsModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Repository permissions"
        >
          <div className="w-full max-w-md bg-app-surface border border-app-border rounded-2xl p-6 shadow-2xl space-y-3 text-xs sm:text-sm">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#598cf2]" />
                <span>Repository Permissions</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowPermissionsModal(false)}
                className="p-1 text-text-muted hover:text-text-primary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-text-secondary">
              Tokens are stored strictly in Bankai&apos;s AES-256-GCM encrypted vault. Bankai uses
              tokens solely to inspect user identity, clone private repos, and read repository context—never publishing AI text automatically.
            </p>
          </div>
        </div>
      )}

      {/* 4. Voice Partner Style Modal */}
      {showStyleModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Partner style"
        >
          <div className="w-full max-w-md bg-app-surface border border-app-border rounded-2xl p-6 shadow-2xl space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Choose Partner Style</h3>
              <button
                type="button"
                onClick={() => setShowStyleModal(false)}
                className="p-1 text-text-muted hover:text-text-primary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {(['teach', 'critical', 'peer'] as PartnerMode[]).map((style) => (
              <button
                key={style}
                type="button"
                onClick={() => {
                  void updatePrefs({ partnerDefaultMode: style });
                  setShowStyleModal(false);
                }}
                className={`w-full p-3 rounded-xl border text-left capitalize cursor-pointer ${
                  preferences.partnerDefaultMode === style
                    ? 'bg-[#2a406c] border-[#4b7beb] text-white'
                    : 'bg-app-editor border-app-border text-text-secondary'
                }`}
              >
                <p className="font-semibold text-sm">{style} mode</p>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 5. Audio Devices Modal */}
      {showAudioDevicesModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Audio devices"
        >
          <div className="w-full max-w-md bg-app-surface border border-app-border rounded-2xl p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Configure Audio Devices</h3>
              <button
                type="button"
                aria-label="Close audio devices"
                onClick={() => setShowAudioDevicesModal(false)}
                className="p-1 text-text-muted hover:text-text-primary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                Input device (Microphone)
              </div>
              <button
                type="button"
                onClick={() => void updatePrefs({ audioInputDevice: 'System microphone' })}
                className={`w-full p-2.5 rounded-lg border text-left cursor-pointer ${
                  preferences.audioInputDevice === 'System microphone'
                    ? 'bg-[#4b7beb]/15 border-[#598cf2] text-text-primary'
                    : 'bg-app-editor border-app-border text-text-secondary'
                }`}
              >
                System microphone (default)
              </button>
              {enumeratedInputs.map((d, idx) => {
                const label = d.label || `Microphone ${idx + 1}`;
                const selected = preferences.audioInputDevice === label || preferences.audioInputDevice === d.deviceId;
                return (
                  <button
                    key={d.deviceId || `in-${idx}`}
                    type="button"
                    onClick={() => void updatePrefs({ audioInputDevice: label })}
                    className={`w-full p-2.5 rounded-lg border text-left cursor-pointer ${
                      selected
                        ? 'bg-[#4b7beb]/15 border-[#598cf2] text-text-primary'
                        : 'bg-app-editor border-app-border text-text-secondary'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            <div className="space-y-2 text-xs pt-1">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                Output device (Speaker / Headphones)
              </div>
              <button
                type="button"
                onClick={() => void updatePrefs({ audioOutputDevice: 'System speakers' })}
                className={`w-full p-2.5 rounded-lg border text-left cursor-pointer ${
                  preferences.audioOutputDevice === 'System speakers'
                    ? 'bg-[#4b7beb]/15 border-[#598cf2] text-text-primary'
                    : 'bg-app-editor border-app-border text-text-secondary'
                }`}
              >
                System speakers (default)
              </button>
              {enumeratedOutputs.map((d, idx) => {
                const label = d.label || `Speaker ${idx + 1}`;
                const selected = preferences.audioOutputDevice === label || preferences.audioOutputDevice === d.deviceId;
                return (
                  <button
                    key={d.deviceId || `out-${idx}`}
                    type="button"
                    onClick={() => void updatePrefs({ audioOutputDevice: label })}
                    className={`w-full p-2.5 rounded-lg border text-left cursor-pointer ${
                      selected
                        ? 'bg-[#4b7beb]/15 border-[#598cf2] text-text-primary'
                        : 'bg-app-editor border-app-border text-text-secondary'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setShowAudioDevicesModal(false)}
                className="px-4 py-1.5 rounded-lg bg-[#4b7beb] hover:bg-[#3d6bd6] text-white text-xs font-semibold cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 6. Voice Shortcut Modal */}
      {showShortcutModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Activation shortcut"
        >
          <div className="w-full max-w-md bg-app-surface border border-app-border rounded-2xl p-6 shadow-2xl space-y-4 text-xs sm:text-sm">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Voice Activation Shortcut</h3>
              <button
                type="button"
                onClick={() => setShowShortcutModal(false)}
                className="p-1 text-text-muted hover:text-text-primary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2">
              {['Hold Space', 'Ctrl + Shift + V', 'Alt + M'].map((sc) => (
                <button
                  key={sc}
                  type="button"
                  onClick={() => {
                    void updatePrefs({ pushToTalkShortcut: sc });
                    setShowShortcutModal(false);
                  }}
                  className="w-full p-2.5 rounded-lg bg-app-editor border border-app-border text-left font-mono cursor-pointer"
                >
                  {sc}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2 text-xs text-text-secondary cursor-pointer">
              <input
                type="checkbox"
                checked={preferences.micOffByDefault}
                onChange={(e) => void updatePrefs({ micOffByDefault: e.target.checked })}
              />
              <span>Keep microphone off by default on startup</span>
            </label>
          </div>
        </div>
      )}

      {/* 7. Privacy Review / Local Data Stats Modals */}
      {privacyModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Privacy details"
        >
          <div className="w-full max-w-md bg-app-surface border border-app-border rounded-2xl p-6 shadow-2xl space-y-3 text-xs sm:text-sm">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">
                {privacyModal === 'telemetry'
                  ? 'Telemetry Audit'
                  : privacyModal === 'cloud'
                  ? 'Cloud Model Requests'
                  : 'Local SQLite Data'}
              </h3>
              <button
                type="button"
                onClick={() => setPrivacyModal(null)}
                className="p-1 text-text-muted hover:text-text-primary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {privacyModal === 'telemetry' && (
              <p className="text-text-secondary">
                Bankai transmits zero analytics, crash reports, or source telemetry. All telemetry collectors are permanently disabled.
              </p>
            )}
            {privacyModal === 'cloud' && (
              <p className="text-text-secondary">
                Model prompts are sent solely when you click Test connection or Send in AI Partner, targeting:{' '}
                <span className="font-mono text-text-primary">
                  {activeLlmConfig?.endpointUrl || 'No cloud endpoint active'}
                </span>
                .
              </p>
            )}
            {privacyModal === 'local' && localStats && (
              <div className="space-y-1.5 font-mono text-xs text-text-secondary bg-app-editor p-3 rounded-xl border border-app-border">
                <p>Projects saved: {localStats.projectCount}</p>
                <p>Activity records: {localStats.activityCount}</p>
                <p>Indexed files: {localStats.indexedFileCount}</p>
                <p>Indexed AST symbols: {localStats.indexedSymbolCount}</p>
                <p>Chat sessions: {localStats.chatSessionCount}</p>
                <p>Chat messages: {localStats.chatMessageCount}</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 8. Clear Local History Confirmation */}
      {confirmClearOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Clear local history confirmation"
        >
          <div className="w-full max-w-md bg-app-surface border border-rose-800/70 rounded-2xl p-6 shadow-2xl space-y-4">
            <h3 className="text-lg font-bold text-text-primary">Clear local history?</h3>
            <p className="text-xs sm:text-sm text-text-secondary">
              This removes cached code indexes, activity timeline entries, open tabs, and AI Partner
              chat history from SQLite. Your cloned repositories and source files on disk are never
              deleted.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isClearingHistory}
                onClick={() => setConfirmClearOpen(false)}
                className="px-4 py-2 rounded-lg bg-app-editor text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isClearingHistory}
                onClick={() => void handleConfirmClearLocalHistory()}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white cursor-pointer"
              >
                {isClearingHistory ? 'Clearing...' : 'Confirm Clear History'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
