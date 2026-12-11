import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowDown,
  ChevronRight,
  Clock,
  Folder,
  Loader2,
  Settings,
  Trash2,
} from 'lucide-react';
import { BankaiLogo } from '@/components/common/BrandIcons';
import type { ActivityTab } from '@/components/common/ActivityBar';
import { backendApi, isTauriRuntime, pickLocalDirectory } from '@/features/backend/tauriApi';
import { formatRelativeTime } from '@/features/backend/relativeTime';
import { getGitForgeClient, RemoteRepositoryItem } from '@/features/git-providers';
import type {
  ActivityRecord,
  DirectoryListing,
  GitEnvironmentInfo,
  ProjectRecord,
} from '@/features/backend/types';
import { CloneRepositoryModal } from './CloneRepositoryModal';
import { FolderPickerModal } from './FolderPickerModal';

export interface LauncherService {
  listRecentProjects: () => Promise<ProjectRecord[]>;
  listRecentActivities: (limit?: number) => Promise<ActivityRecord[]>;
  pickDirectory: () => Promise<string | null>;
  openLocalProject: (localPath: string) => Promise<ProjectRecord>;
  cloneRepository: (
    remoteUrl: string,
    destinationDir: string,
    branch?: string,
    providerHint?: string
  ) => Promise<ProjectRecord>;
  removeProject: (projectId: string) => Promise<void>;
  getHomeDir?: () => Promise<string>;
  listDirectory?: (path?: string) => Promise<DirectoryListing>;
  detectGitEnvironment?: () => Promise<GitEnvironmentInfo>;
  listConnectedRepos?: () => Promise<RemoteRepositoryItem[]>;
}

const defaultLauncherService: LauncherService = {
  listRecentProjects: () =>
    isTauriRuntime() ? backendApi.listRecentProjects() : Promise.resolve([]),
  listRecentActivities: (limit = 15) =>
    isTauriRuntime() ? backendApi.listRecentActivities(limit) : Promise.resolve([]),
  pickDirectory: () => pickLocalDirectory('Select Repository or Project Folder'),
  openLocalProject: (localPath) => backendApi.openLocalProject(localPath),
  cloneRepository: (remoteUrl, destinationDir, branch, providerHint) =>
    backendApi.cloneRepository(remoteUrl, destinationDir, branch, providerHint),
  removeProject: (projectId) => backendApi.removeProject(projectId),
  getHomeDir: () => (isTauriRuntime() ? backendApi.getHomeDir() : Promise.resolve('')),
  listDirectory: (path?: string) => backendApi.listFilesystemDirectory(path),
  detectGitEnvironment: () =>
    isTauriRuntime()
      ? backendApi.detectGitEnvironment()
      : Promise.resolve({
          gitInstalled: false,
          gitVersion: null,
          userName: null,
          userEmail: null,
          credentialHelper: null,
          connectedProviders: [],
        }),
  listConnectedRepos: async () => {
    if (!isTauriRuntime()) return [];
    const accounts = await backendApi.listGitAccounts().catch(() => []);
    if (accounts.length === 0) return [];
    const results = await Promise.all(
      accounts.map(async (acc) => {
        try {
          const token = acc.secretRef
            ? (await backendApi.getSecret(acc.secretRef).catch(() => null)) || ''
            : '';
          if (!token) return [];
          const client = getGitForgeClient(acc.provider);
          if (!client.listAccessibleRepos) return [];
          return await client.listAccessibleRepos(token, acc.instanceUrl);
        } catch {
          return [];
        }
      })
    );
    return results.flat();
  },
};

interface ProjectLauncherProps {
  onLaunchProject: (project: ProjectRecord, initialTab?: ActivityTab) => void;
  onOpenSettings?: () => void;
  onBack?: () => void;
  service?: LauncherService;
}

export const ProjectLauncher: React.FC<ProjectLauncherProps> = ({
  onLaunchProject,
  onOpenSettings,
  onBack,
  service = defaultLauncherService,
}) => {
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [activities, setActivities] = useState<ActivityRecord[]>([]);
  const [expandedActivityGroups, setExpandedActivityGroups] = useState<Record<string, boolean>>({});
  const [homeDir, setHomeDir] = useState('');
  const [gitEnv, setGitEnv] = useState<GitEnvironmentInfo | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isOpeningFolder, setIsOpeningFolder] = useState(false);
  const [isCloneModalOpen, setIsCloneModalOpen] = useState(false);
  const [isFolderPickerOpen, setIsFolderPickerOpen] = useState(false);
  const [connectedRepos, setConnectedRepos] = useState<RemoteRepositoryItem[]>([]);
  const [loadingRepos, setLoadingRepos] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadConnectedRepositories = useCallback(async () => {
    if (!service.listConnectedRepos) return;
    setLoadingRepos(true);
    try {
      const repos = await service.listConnectedRepos();
      setConnectedRepos(repos);
    } catch {
      setConnectedRepos([]);
    } finally {
      setLoadingRepos(false);
    }
  }, [service]);

  const refreshData = useCallback(async () => {
    setIsLoading(true);
    try {
      const [recentProjects, recentActivities, detectedHome, detectedGit] = await Promise.all([
        service.listRecentProjects(),
        service.listRecentActivities(50),
        service.getHomeDir ? service.getHomeDir().catch(() => '') : Promise.resolve(''),
        service.detectGitEnvironment
          ? service.detectGitEnvironment().catch(() => null)
          : Promise.resolve(null),
      ]);
      setProjects(recentProjects);
      setActivities(recentActivities);
      if (detectedHome) setHomeDir(detectedHome);
      if (detectedGit) setGitEnv(detectedGit);
    } catch (err: any) {
      setError(typeof err === 'string' ? err : err?.message || 'Failed to load workspace data.');
    } finally {
      setIsLoading(false);
    }
  }, [service]);

  useEffect(() => {
    void refreshData();
  }, [refreshData]);

  const openPathAndLaunch = async (selectedPath: string, initialTab?: ActivityTab) => {
    setIsOpeningFolder(true);
    setError(null);
    try {
      const opened = await service.openLocalProject(selectedPath);
      onLaunchProject(opened, initialTab);
    } catch (err: any) {
      setError(typeof err === 'string' ? err : err?.message || 'Unable to open local folder.');
    } finally {
      setIsOpeningFolder(false);
    }
  };

  const handleOpenLocalFolder = async (e?: React.MouseEvent) => {
    if (e && e.type === 'contextmenu') {
      e.preventDefault();
    }
    setError(null);
    setIsOpeningFolder(true);
    try {
      const selectedPath = await service.pickDirectory();
      if (!selectedPath) {
        return;
      }
      const opened = await service.openLocalProject(selectedPath);
      onLaunchProject(opened);
    } catch (err: any) {
      // If native OS dialog fails (e.g. WSL headless GTK portal missing), open built-in filesystem browser
      if (service.listDirectory && (isTauriRuntime() || service !== defaultLauncherService)) {
        setIsFolderPickerOpen(true);
      } else {
        setError(typeof err === 'string' ? err : err?.message || 'Unable to open local folder.');
      }
    } finally {
      setIsOpeningFolder(false);
    }
  };

  const handleOpenRecentProject = async (project: ProjectRecord, initialTab?: ActivityTab) => {
    setError(null);
    if (project.status === 'missing') {
      setError(`Folder not found on disk: ${project.localPath}`);
      return;
    }

    try {
      const refreshed = await service.openLocalProject(project.localPath);
      onLaunchProject(refreshed, initialTab);
    } catch (err: any) {
      setError(typeof err === 'string' ? err : err?.message || 'Failed to open project.');
    }
  };

  const handleActivityClick = async (activity: ActivityRecord) => {
    setError(null);

    if (activity.eventType === 'git_connected' || activity.eventType === 'ai_connected') {
      onOpenSettings?.();
      return;
    }

    if (activity.projectId) {
      const targetProject = projects.find((p) => p.id === activity.projectId);
      if (!targetProject) {
        setError('The project linked to this activity is no longer in your recent list.');
        return;
      }

      const targetTab: ActivityTab =
        activity.eventType === 'tests_run'
          ? 'testing'
          : activity.eventType === 'commit_reviewed'
          ? 'source-control'
          : 'explorer';

      await handleOpenRecentProject(targetProject, targetTab);
      return;
    }

    onOpenSettings?.();
  };

  const handleRemoveRecent = async (e: React.MouseEvent, projectId: string) => {
    e.stopPropagation();
    setError(null);
    try {
      await service.removeProject(projectId);
      await refreshData();
    } catch (err: any) {
      setError(typeof err === 'string' ? err : err?.message || 'Failed to remove project.');
    }
  };

  const groupedActivities = useMemo(() => {
    const buckets = new Map<string, ActivityRecord[]>();
    const sorted = [...activities].sort((a, b) => b.createdAt - a.createdAt);
    for (const item of sorted) {
      const key = item.projectId
        ? `project:${item.projectId}`
        : `global:${item.eventType}:${item.title}`;
      const list = buckets.get(key);
      if (list) {
        list.push(item);
      } else {
        buckets.set(key, [item]);
      }
    }
    return Array.from(buckets.entries())
      .map(([key, items]) => ({
        key,
        latest: items[0],
        earlier: items.slice(1),
      }))
      .sort((a, b) => b.latest.createdAt - a.latest.createdAt);
  }, [activities]);

  const toggleGroupHistory = (key: string) => {
    setExpandedActivityGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const getToneClass = (tone: ActivityRecord['tone']) => {
    if (tone === 'success') return 'text-emerald-400';
    if (tone === 'warning') return 'text-amber-400';
    if (tone === 'error') return 'text-rose-400';
    return 'text-text-muted';
  };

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
            PROJECT LAUNCHER
          </span>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onOpenSettings?.()}
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-app-surface border border-app-border text-xs font-medium text-text-muted hover:text-text-primary hover:border-[#3a445d] transition-colors cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Settings</span>
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="w-full my-auto py-4">
        <div className="mb-8">
          <h1 className="text-2xl sm:text-3xl lg:text-4xl font-bold text-text-primary tracking-tight mb-2">
            Where do you want to contribute?
          </h1>
          <p className="text-base sm:text-lg text-text-secondary max-w-2xl">
            Open any repository on your system to build its contribution profile, index the code, and start working with policy-aware guidance.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-6 p-3.5 rounded-xl bg-rose-950/40 border border-rose-800/60 flex items-center gap-3 text-rose-300 text-sm"
          >
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
          {/* Left Column: OPEN PROJECT & RECENT */}
          <div className="lg:col-span-7 space-y-8">
            {/* OPEN PROJECT */}
            <div>
              <p className="text-xs font-bold tracking-wider text-text-muted uppercase mb-3">
                OPEN PROJECT
              </p>
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setIsCloneModalOpen(true);
                    void loadConnectedRepositories();
                  }}
                  className="w-full p-4 rounded-xl bg-app-surface border border-app-border hover:border-[#598cf2] flex items-center justify-between group transition-all text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3.5">
                    <div className="w-9 h-9 rounded-lg bg-app-elevated flex items-center justify-center text-[#598cf2] group-hover:scale-105 transition-transform">
                      <ArrowDown className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-base font-semibold text-text-primary">Clone repository</h3>
                      <p className="text-xs text-text-muted mt-0.5">
                        Browse connected repositories or clone any Git URL
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-text-muted group-hover:text-[#598cf2] transition-colors" />
                </button>

                <button
                  type="button"
                  onClick={handleOpenLocalFolder}
                  onContextMenu={handleOpenLocalFolder}
                  disabled={isOpeningFolder}
                  className="w-full p-4 rounded-xl bg-app-surface border border-app-border hover:border-[#598cf2] flex items-center justify-between group transition-all text-left cursor-pointer disabled:opacity-60"
                >
                  <div className="flex items-center gap-3.5">
                    <div className="w-9 h-9 rounded-lg bg-app-elevated flex items-center justify-center text-[#598cf2] group-hover:scale-105 transition-transform">
                      {isOpeningFolder ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Folder className="w-4 h-4" />
                      )}
                    </div>
                    <div>
                      <h3 className="text-base font-semibold text-text-primary">Open local folder</h3>
                      <p className="text-xs text-text-muted mt-0.5">
                        Select any directory on your computer (not restricted to Bankai)
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-text-muted group-hover:text-[#598cf2] transition-colors" />
                </button>
              </div>
            </div>

            {/* RECENT */}
            <div>
              <p className="text-xs font-bold tracking-wider text-text-muted uppercase mb-3 flex items-center gap-2">
                <Clock className="w-3.5 h-3.5" />
                <span>RECENT</span>
              </p>

              {isLoading ? (
                <div className="p-4 rounded-xl bg-app-surface/50 border border-app-border flex items-center gap-2.5 text-sm text-text-muted">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Loading recent workspaces...</span>
                </div>
              ) : projects.length === 0 ? (
                <div className="p-5 rounded-xl bg-app-surface/40 border border-dashed border-app-border text-sm text-text-muted">
                  No recent repositories yet. Clone a URL or open a local folder to get started.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {projects.map((project) => (
                    <div
                      key={project.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => void handleOpenRecentProject(project)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          void handleOpenRecentProject(project);
                        }
                      }}
                      className="p-3.5 rounded-xl bg-app-surface/70 border border-app-border hover:border-[#3a445d] cursor-pointer flex items-center justify-between gap-3 group transition-all"
                    >
                      <div className="min-w-0">
                        <p className="text-base font-semibold text-text-primary group-hover:text-[#598cf2] transition-colors truncate">
                          {project.name}
                        </p>
                        <p className="text-xs text-text-muted font-mono mt-0.5 truncate">
                          {project.localPath} · last opened {formatRelativeTime(project.lastOpenedAt)}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {project.status === 'missing' ? (
                          <span className="text-xs font-semibold px-2.5 py-1 rounded-md bg-amber-950/50 text-amber-400 border border-amber-800/60">
                            Missing
                          </span>
                        ) : (
                          project.isActive && (
                            <span className="text-xs font-semibold px-2.5 py-1 rounded-md bg-app-elevated text-[#598cf2] border border-app-border">
                              Active
                            </span>
                          )
                        )}
                        <button
                          type="button"
                          onClick={(e) => void handleRemoveRecent(e, project.id)}
                          aria-label={`Remove ${project.name}`}
                          title="Remove from recent"
                          className="p-1.5 rounded-lg text-text-muted hover:text-rose-400 hover:bg-app-elevated transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Column: RECENT ACTIVITY (Clickable navigation) */}
          <div className="lg:col-span-5 bg-app-surface border border-app-border rounded-2xl p-6 shadow-xl">
            <p className="text-xs font-bold tracking-wider text-text-muted uppercase mb-4 flex items-center gap-2">
              <Activity className="w-3.5 h-3.5 text-[#598cf2]" />
              <span>RECENT ACTIVITY</span>
            </p>

            {isLoading ? (
              <div className="py-10 flex items-center justify-center gap-2 text-sm text-text-muted">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Loading activity...</span>
              </div>
            ) : activities.length === 0 ? (
              <div className="py-10 px-4 flex flex-col items-center justify-center text-center">
                <div className="flex items-center gap-3 mb-3">
                  <span className="text-2xl font-bold tracking-tight text-text-primary">Bankai</span>
                  <div className="w-9 h-9 rounded-lg bg-app-bg border border-app-border flex items-center justify-center">
                    <BankaiLogo className="w-5 h-5 text-[#598cf2]" />
                  </div>
                </div>
                <p className="text-sm text-text-secondary">Open Source Contribution Environment</p>
                <p className="text-xs text-text-muted mt-2 max-w-xs">
                  Indexing, test runs, and repository activity will appear here once you open a workspace.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {groupedActivities.map((group, index) => {
                  const item = group.latest;
                  const isExpanded = Boolean(expandedActivityGroups[group.key]);
                  return (
                    <div
                      key={group.key}
                      className={
                        index < groupedActivities.length - 1
                          ? 'border-b border-app-border/70 pb-2'
                          : ''
                      }
                    >
                      <button
                        type="button"
                        onClick={() => void handleActivityClick(item)}
                        className="w-full text-left p-2.5 -mx-2.5 rounded-xl hover:bg-app-elevated/70 transition-colors flex items-start justify-between gap-3 group cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-text-primary group-hover:text-[#598cf2] transition-colors truncate">
                            {item.title}
                          </p>
                          {item.subtitle && (
                            <p className={`text-xs mt-0.5 truncate ${getToneClass(item.tone)}`}>
                              {item.subtitle}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-xs text-text-muted">
                            {formatRelativeTime(item.createdAt)}
                          </span>
                          <ChevronRight className="w-3.5 h-3.5 text-[#525b6e] group-hover:text-[#598cf2] transition-colors" />
                        </div>
                      </button>

                      {group.earlier.length > 0 && (
                        <div className="mt-0.5 mb-1">
                          <button
                            type="button"
                            aria-expanded={isExpanded}
                            onClick={() => toggleGroupHistory(group.key)}
                            className="text-[11px] text-text-muted hover:text-[#598cf2] transition-colors cursor-pointer"
                          >
                            {isExpanded
                              ? 'Hide earlier activity'
                              : `+${group.earlier.length} earlier event${group.earlier.length > 1 ? 's' : ''}`}
                          </button>
                          {isExpanded && (
                            <div className="mt-1.5 pl-3 border-l border-app-border space-y-1">
                              {group.earlier.map((prevItem) => (
                                <button
                                  key={prevItem.id}
                                  type="button"
                                  onClick={() => void handleActivityClick(prevItem)}
                                  className="w-full text-left py-1 px-2 rounded-lg hover:bg-app-elevated/50 flex items-center justify-between gap-2 text-xs text-text-secondary cursor-pointer"
                                >
                                  <span className="truncate">{prevItem.title}</span>
                                  <span className="text-[11px] text-text-muted shrink-0">
                                    {formatRelativeTime(prevItem.createdAt)}
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Optional Back Navigation */}
      {onBack && (
        <div className="w-full pt-6 border-t border-app-border">
          <div className="flex items-center justify-start">
            <button
              type="button"
              onClick={onBack}
              className="px-6 py-2.5 rounded-xl bg-app-elevated hover:bg-app-elevated border border-app-border text-text-primary text-sm font-medium transition-colors cursor-pointer"
            >
              Back
            </button>
          </div>
        </div>
      )}

      <CloneRepositoryModal
        isOpen={isCloneModalOpen}
        onClose={() => setIsCloneModalOpen(false)}
        onBrowseDirectory={service.pickDirectory}
        onListDirectory={service.listDirectory}
        defaultHomeDir={homeDir}
        connectedProviders={gitEnv?.connectedProviders || []}
        connectedRepos={connectedRepos}
        loadingRepos={loadingRepos}
        onClone={service.cloneRepository}
        onClonedSuccess={(project) => {
          setIsCloneModalOpen(false);
          onLaunchProject(project);
        }}
      />

      {service.listDirectory && (
        <FolderPickerModal
          isOpen={isFolderPickerOpen}
          title="Open Local Folder"
          onClose={() => setIsFolderPickerOpen(false)}
          onListDirectory={service.listDirectory}
          onSelectFolder={(selectedPath) => {
            void openPathAndLaunch(selectedPath);
          }}
        />
      )}
      </div>
    </div>
  );
};
