import { useEffect, useState } from "react";
import type { ActivityTab } from "./components/common/ActivityBar";
import { WelcomeWizard } from "./components/setup/WelcomeWizard";
import { ProjectLauncher } from "./components/launcher/ProjectLauncher";
import { Workspace } from "./components/workspace/Workspace";
import {
  DEFAULT_APP_PREFERENCES,
  SettingsPage,
  SettingsTab,
} from "./components/settings/SettingsPage";
import type { VerifiedLlmConfig } from "./components/setup/Step3AiProvider";
import type { GitAccountProfile } from "./features/git-providers";
import { backendApi, isTauriRuntime } from "./features/backend/tauriApi";
import { applyUiScale, getStoredUiScale } from "./features/backend/uiScale";
import {
  disposeNeuralVoiceWorker,
  warmupNeuralVoiceWorker,
} from "./features/voice/neuralWorkerClient";
import type {
  AppPreferencesRecord,
  ContributionProfileRecord,
  ProjectRecord,
  VoicePackStatus,
} from "./features/backend/types";

type AppViewMode = "wizard" | "launcher" | "workspace";

export function App() {
  const [viewMode, setViewMode] = useState<AppViewMode>("wizard");
  const [activeTab, setActiveTab] = useState<ActivityTab>("explorer");
  const [activeProject, setActiveProject] = useState<ProjectRecord | null>(null);
  const [activeProfile, setActiveProfile] = useState<ContributionProfileRecord | null>(null);
  const [connectedGitAccount, setConnectedGitAccount] = useState<GitAccountProfile | null>(null);
  const [activeLlmConfig, setActiveLlmConfig] = useState<VerifiedLlmConfig | null>(null);
  const [preferences, setPreferences] = useState<AppPreferencesRecord>(DEFAULT_APP_PREFERENCES);
  const [voicePackStatus, setVoicePackStatus] = useState<VoicePackStatus | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("llm");
  const [openAiPanelSeq, setOpenAiPanelSeq] = useState(0);

  // Sync active theme attribute to root element for CSS variable overrides
  useEffect(() => {
    document.documentElement.dataset.theme = preferences.theme;
  }, [preferences.theme]);

  // Pre-warm Whisper STT ONNX worker in the background after startup when Voice Pack is ready
  useEffect(() => {
    if (!isTauriRuntime()) return;
    if (voicePackStatus?.status === "ready") {
      const timer = setTimeout(() => {
        void warmupNeuralVoiceWorker().catch(() => {});
      }, 2000);
      return () => clearTimeout(timer);
    }
    disposeNeuralVoiceWorker();
    return undefined;
  }, [voicePackStatus?.status]);

  // Apply persisted UI zoom on startup and support Ctrl+= / Ctrl+- / Ctrl+0 UI zoom shortcuts
  useEffect(() => {
    applyUiScale(getStoredUiScale());
    const onScaleShortcut = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (e.key === "=" || e.key === "+") {
        e.preventDefault();
        applyUiScale(getStoredUiScale() + 0.1);
      } else if (e.key === "-") {
        e.preventDefault();
        applyUiScale(getStoredUiScale() - 0.1);
      } else if (e.key === "0") {
        e.preventDefault();
        applyUiScale(1);
      }
    };
    window.addEventListener("keydown", onScaleShortcut);
    return () => window.removeEventListener("keydown", onScaleShortcut);
  }, []);

  // Global Ctrl + , shortcut for Settings outside Workspace (Workspace also handles it)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === ",") {
        e.preventDefault();
        setIsSettingsOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Restore SQLite onboarding/project/preferences state automatically inside Tauri desktop runtime
  useEffect(() => {
    if (!isTauriRuntime()) return;

    void (async () => {
      try {
        const [projects, gitAccounts, llmProviders, savedPreferences, savedVoicePack] = await Promise.all([
          backendApi.listRecentProjects(),
          backendApi.listGitAccounts(),
          backendApi.listLlmProviders(),
          backendApi.getAppPreferences().catch(() => null),
          backendApi.getVoicePackStatus().catch(() => null),
        ]);

        if (savedPreferences) {
          setPreferences(savedPreferences);
        }
        if (savedVoicePack) {
          setVoicePackStatus(savedVoicePack);
        }

        if (gitAccounts.length > 0) {
          const primary = gitAccounts[0];
          const decryptedToken = primary.secretRef
            ? (await backendApi.getSecret(primary.secretRef).catch(() => null)) || ""
            : "";
          setConnectedGitAccount({
            id: primary.id,
            provider: primary.provider,
            authMethod: primary.authMethod,
            instanceUrl: primary.instanceUrl,
            username: primary.username,
            displayName: primary.displayName || primary.username,
            email: primary.email || undefined,
            avatarUrl: primary.avatarUrl || undefined,
            token: decryptedToken,
            scopes: JSON.parse(primary.scopesJson || "[]"),
            connectedAt: new Date(primary.connectedAt).toISOString(),
          });
        }

        if (llmProviders.length > 0) {
          const primaryLlm = llmProviders[0];
          const decryptedKey = primaryLlm.secretRef
            ? (await backendApi.getSecret(primaryLlm.secretRef).catch(() => null)) || ""
            : "";
          setActiveLlmConfig({
            provider: primaryLlm.provider,
            endpointUrl: primaryLlm.endpointUrl,
            apiKey: decryptedKey,
            selectedModel: primaryLlm.selectedModel,
            explanationModel: primaryLlm.explanationModel,
            voicePartnerMode: primaryLlm.voicePartnerMode,
            voiceSupported: primaryLlm.voiceSupported,
          });
        }

        if (projects.length > 0) {
          setViewMode("launcher");
        }
      } catch {
        // Stay in wizard on fresh initialization
      }
    })();
  }, []);

  const handleGitConnected = (account: GitAccountProfile) => {
    setConnectedGitAccount(account);
    if (!isTauriRuntime()) return;

    void (async () => {
      try {
        const secretRef = `vault:git:${account.provider}:${account.username}`;
        if (account.token) {
          await backendApi.saveSecret(secretRef, account.token);
        }
        await backendApi.saveGitAccount({
          id: account.id,
          provider: account.provider,
          instanceUrl: account.instanceUrl,
          username: account.username,
          displayName: account.displayName || null,
          email: account.email || null,
          avatarUrl: account.avatarUrl || null,
          authMethod: account.authMethod,
          scopesJson: JSON.stringify(account.scopes || []),
          secretRef,
          isDefault: true,
          connectedAt: Date.now(),
        });
        await backendApi.recordActivity(
          null,
          "git_connected",
          `Connected ${account.provider} account`,
          `@${account.username} verified`,
          "success"
        );
      } catch {
        // Non-fatal UI warning handled elsewhere
      }
    })();
  };

  const handleLlmVerified = (config: VerifiedLlmConfig) => {
    setActiveLlmConfig(config);
    if (!isTauriRuntime()) return;

    void (async () => {
      try {
        const secretRef = config.apiKey ? `vault:llm:${config.provider}` : null;
        if (secretRef && config.apiKey) {
          await backendApi.saveSecret(secretRef, config.apiKey);
        }
        await backendApi.saveLlmProvider({
          id: "",
          provider: config.provider,
          endpointUrl: config.endpointUrl,
          selectedModel: config.selectedModel,
          explanationModel: config.explanationModel,
          voicePartnerMode: config.voicePartnerMode,
          voiceSupported: config.voiceSupported,
          secretRef,
          isDefault: true,
          lastVerifiedAt: Date.now(),
        });
        await backendApi.recordActivity(
          null,
          "ai_connected",
          `Verified ${config.provider} model`,
          config.selectedModel,
          "success"
        );
      } catch {
        // Non-fatal
      }
    })();
  };

  const handleLaunchProject = async (project?: ProjectRecord, initialTab?: ActivityTab) => {
    if (!project) {
      setViewMode("launcher");
      return;
    }

    setActiveProject(project);
    if (initialTab) {
      setActiveTab(initialTab);
    }
    setViewMode("workspace");

    if (isTauriRuntime()) {
      try {
        const profile = await backendApi.getContributionProfile(project.id);
        setActiveProfile(profile);
      } catch {
        setActiveProfile(null);
      }
    }
  };

  const openSettings = (tab: SettingsTab = "llm") => {
    setSettingsTab(tab);
    setIsSettingsOpen(true);
  };

  const handleUpdatePreferences = (patch: Partial<AppPreferencesRecord>) => {
    setPreferences((prev) => {
      const next = { ...prev, ...patch };
      if (isTauriRuntime()) {
        void backendApi.saveAppPreferences(next).catch(() => {});
      }
      return next;
    });
  };

  const settingsBackLabel =
    viewMode === "workspace"
      ? "Back to workspace"
      : viewMode === "launcher"
      ? "Back to launcher"
      : "Back to setup";

  const renderSettingsOverlay = () => (
    <SettingsPage
      initialTab={settingsTab}
      backLabel={settingsBackLabel}
      activeLlmConfig={activeLlmConfig}
      connectedGitAccount={connectedGitAccount}
      preferences={preferences}
      onBack={() => setIsSettingsOpen(false)}
      onTryVoicePartner={() => {
        setIsSettingsOpen(false);
        if (activeProject) {
          setViewMode("workspace");
          setOpenAiPanelSeq((s) => s + 1);
        }
      }}
      onLlmConfigUpdated={(config) => setActiveLlmConfig(config)}
      onGitAccountUpdated={(account) => setConnectedGitAccount(account)}
      onPreferencesUpdated={(nextPrefs) => setPreferences(nextPrefs)}
      onVoicePackStatusChange={setVoicePackStatus}
      onLocalHistoryCleared={() =>
        setActiveProject((prev) => (prev ? { ...prev, astSymbolCount: 0 } : prev))
      }
    />
  );

  if (isSettingsOpen && (viewMode !== "workspace" || !activeProject)) {
    return renderSettingsOverlay();
  }

  if (viewMode === "wizard") {
    return (
      <WelcomeWizard
        onComplete={(project) => void handleLaunchProject(project)}
        onGitAccountConnected={handleGitConnected}
        onLlmProviderVerified={handleLlmVerified}
        onOpenSettings={() => openSettings("llm")}
      />
    );
  }

  if (viewMode === "launcher" || !activeProject) {
    return (
      <ProjectLauncher
        onLaunchProject={(project, initialTab) => void handleLaunchProject(project, initialTab)}
        onOpenSettings={() => openSettings("llm")}
      />
    );
  }

  return (
    <div className="h-full w-full overflow-hidden">
      <div className={isSettingsOpen ? "hidden" : "h-full w-full"}>
        <Workspace
          project={activeProject}
          profile={activeProfile}
          initialTab={activeTab}
          llmConfig={activeLlmConfig}
          preferences={preferences}
          onUpdatePreferences={handleUpdatePreferences}
          onProfileUpdated={(nextProfile) => setActiveProfile(nextProfile)}
          voicePackReady={voicePackStatus?.status === "ready"}
          openAiPanelSeq={openAiPanelSeq}
          onOpenProject={() => setViewMode("launcher")}
          onOpenSettings={(tab) => openSettings(tab || "llm")}
          onProjectSymbolCountChange={(count) =>
            setActiveProject((prev) => (prev ? { ...prev, astSymbolCount: count } : prev))
          }
        />
      </div>
      {isSettingsOpen && renderSettingsOverlay()}
    </div>
  );
}

export default App;
