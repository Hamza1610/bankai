import { useEffect, useState } from "react";
import { X } from "lucide-react";
import type { ActivityTab } from "./components/common/ActivityBar";
import { WelcomeWizard } from "./components/setup/WelcomeWizard";
import { ProjectLauncher } from "./components/launcher/ProjectLauncher";
import { Workspace } from "./components/workspace/Workspace";
import type { VerifiedLlmConfig } from "./components/setup/Step3AiProvider";
import type { GitAccountProfile } from "./features/git-providers";
import { backendApi, isTauriRuntime } from "./features/backend/tauriApi";
import type { ContributionProfileRecord, ProjectRecord } from "./features/backend/types";

type AppViewMode = "wizard" | "launcher" | "workspace";

export function App() {
  const [viewMode, setViewMode] = useState<AppViewMode>("wizard");
  const [activeTab, setActiveTab] = useState<ActivityTab>("explorer");
  const [activeProject, setActiveProject] = useState<ProjectRecord | null>(null);
  const [activeProfile, setActiveProfile] = useState<ContributionProfileRecord | null>(null);
  const [connectedGitAccount, setConnectedGitAccount] = useState<GitAccountProfile | null>(null);
  const [activeLlmConfig, setActiveLlmConfig] = useState<VerifiedLlmConfig | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  // Restore SQLite onboarding/project state automatically inside Tauri desktop runtime
  useEffect(() => {
    if (!isTauriRuntime()) return;

    void (async () => {
      try {
        const [projects, gitAccounts, llmProviders] = await Promise.all([
          backendApi.listRecentProjects(),
          backendApi.listGitAccounts(),
          backendApi.listLlmProviders(),
        ]);

        if (gitAccounts.length > 0) {
          const primary = gitAccounts[0];
          setConnectedGitAccount({
            id: primary.id,
            provider: primary.provider,
            authMethod: primary.authMethod,
            instanceUrl: primary.instanceUrl,
            username: primary.username,
            displayName: primary.displayName || primary.username,
            email: primary.email || undefined,
            avatarUrl: primary.avatarUrl || undefined,
            token: "",
            scopes: JSON.parse(primary.scopesJson || "[]"),
            connectedAt: new Date(primary.connectedAt).toISOString(),
          });
        }

        if (llmProviders.length > 0) {
          const primaryLlm = llmProviders[0];
          setActiveLlmConfig({
            provider: primaryLlm.provider,
            endpointUrl: primaryLlm.endpointUrl,
            apiKey: "",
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
          secretRef: `vault:git:${account.provider}:${account.username}`,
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
        await backendApi.saveLlmProvider({
          id: "",
          provider: config.provider,
          endpointUrl: config.endpointUrl,
          selectedModel: config.selectedModel,
          explanationModel: config.explanationModel,
          voicePartnerMode: config.voicePartnerMode,
          voiceSupported: config.voiceSupported,
          secretRef: config.apiKey ? `vault:llm:${config.provider}` : null,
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

  const renderSettingsModal = () => {
    if (!isSettingsOpen) return null;
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
      >
        <div className="w-full max-w-lg bg-[#1f2430] border border-[#2b3548] rounded-2xl p-6 shadow-2xl text-white">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xl font-bold">Bankai Settings</h2>
            <button
              type="button"
              onClick={() => setIsSettingsOpen(false)}
              className="p-1.5 rounded-lg text-[#878fa1] hover:text-white hover:bg-[#252b3a] cursor-pointer"
              aria-label="Close settings"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-4 text-sm">
            <div className="p-4 rounded-xl bg-[#14171f] border border-[#2b3245]">
              <p className="text-xs uppercase tracking-wider text-[#878fa1] font-semibold mb-1">
                Git Account
              </p>
              {connectedGitAccount ? (
                <p className="text-white">
                  {connectedGitAccount.provider} (@{connectedGitAccount.username})
                </p>
              ) : (
                <p className="text-[#878fa1]">No Git account connected</p>
              )}
            </div>

            <div className="p-4 rounded-xl bg-[#14171f] border border-[#2b3245]">
              <p className="text-xs uppercase tracking-wider text-[#878fa1] font-semibold mb-1">
                AI Provider
              </p>
              {activeLlmConfig ? (
                <p className="text-white">
                  {activeLlmConfig.provider} · {activeLlmConfig.selectedModel}
                </p>
              ) : (
                <p className="text-[#878fa1]">No AI provider configured</p>
              )}
            </div>
          </div>

          <div className="mt-6 flex items-center justify-between">
            <button
              type="button"
              onClick={() => {
                setIsSettingsOpen(false);
                setViewMode("wizard");
              }}
              className="px-4 py-2 rounded-xl bg-[#1c2230] hover:bg-[#232b3d] border border-[#2b3548] text-sm font-medium cursor-pointer"
            >
              Reconfigure Accounts & LLM
            </button>
            <button
              type="button"
              onClick={() => setIsSettingsOpen(false)}
              className="px-5 py-2 rounded-xl bg-[#4b7beb] hover:bg-[#3d6bd6] text-sm font-semibold cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    );
  };

  if (viewMode === "wizard") {
    return (
      <>
        <WelcomeWizard
          onComplete={(project) => void handleLaunchProject(project)}
          onGitAccountConnected={handleGitConnected}
          onLlmProviderVerified={handleLlmVerified}
          onOpenSettings={() => setIsSettingsOpen(true)}
        />
        {renderSettingsModal()}
      </>
    );
  }

  if (viewMode === "launcher" || !activeProject) {
    return (
      <>
        <ProjectLauncher
          onLaunchProject={(project, initialTab) => void handleLaunchProject(project, initialTab)}
          onOpenSettings={() => setIsSettingsOpen(true)}
        />
        {renderSettingsModal()}
      </>
    );
  }

  return (
    <>
      <Workspace
        project={activeProject}
        profile={activeProfile}
        initialTab={activeTab}
        llmConfig={activeLlmConfig}
        onOpenProject={() => setViewMode("launcher")}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onProjectSymbolCountChange={(count) =>
          setActiveProject((prev) => (prev ? { ...prev, astSymbolCount: count } : prev))
        }
      />
      {renderSettingsModal()}
    </>
  );
}

export default App;
