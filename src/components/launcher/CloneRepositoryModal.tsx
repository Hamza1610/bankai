import React, { useEffect, useState } from 'react';
import { AlertCircle, FolderOpen, GitBranch, Loader2, Terminal, X } from 'lucide-react';
import type { DirectoryListing, GitEnvironmentInfo, ProjectRecord } from '@/features/backend/types';
import { FolderPickerModal } from './FolderPickerModal';

interface CloneRepositoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onBrowseDirectory: () => Promise<string | null>;
  onListDirectory?: (path?: string) => Promise<DirectoryListing>;
  defaultHomeDir?: string;
  gitEnv?: GitEnvironmentInfo | null;
  onClone: (
    remoteUrl: string,
    destinationDir: string,
    branch?: string,
    providerHint?: string
  ) => Promise<ProjectRecord>;
  onClonedSuccess: (project: ProjectRecord) => void;
}

function deriveRepoFolderName(url: string): string {
  const trimmed = url.trim().replace(/\/+$/, '').replace(/\.git$/, '');
  if (!trimmed) return '';
  const parts = trimmed.split(/[/:]/).filter(Boolean);
  return parts[parts.length - 1] || '';
}

function detectProviderHint(url: string, connectedProviders: string[] = []): string {
  const lower = url.toLowerCase();
  if (lower.includes('github.com')) return 'github';
  if (lower.includes('gitlab')) return 'gitlab';
  if (lower.includes('codeberg.org') || lower.includes('forgejo') || lower.includes('gitea')) {
    return 'forgejo';
  }
  for (const entry of connectedProviders) {
    const match = entry.match(/^(\w+)\s+\((.+)\)$/);
    if (match) {
      try {
        const host = new URL(match[2]).host.toLowerCase();
        if (lower.includes(host)) return match[1];
      } catch {
        // Ignore malformed connected provider entry
      }
    }
  }
  return 'auto';
}

function isValidCloneUrl(url: string): boolean {
  const trimmed = url.trim();
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('ssh://') ||
    trimmed.startsWith('git@')
  );
}

export const CloneRepositoryModal: React.FC<CloneRepositoryModalProps> = ({
  isOpen,
  onClose,
  onBrowseDirectory,
  onListDirectory,
  defaultHomeDir = '',
  gitEnv = null,
  onClone,
  onClonedSuccess,
}) => {
  const [remoteUrl, setRemoteUrl] = useState('');
  const [destinationDir, setDestinationDir] = useState('');
  const [destEditedManually, setDestEditedManually] = useState(false);
  const [branch, setBranch] = useState('');
  const [providerHint, setProviderHint] = useState('auto');
  const [isCloning, setIsCloning] = useState(false);
  const [isFallbackPickerOpen, setIsFallbackPickerOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setDestEditedManually(false);
      setError(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const applySuggestedPath = (parentDir: string, url: string) => {
    const repoName = deriveRepoFolderName(url);
    const separator = parentDir.includes('\\') ? '\\' : '/';
    const cleanedParent = parentDir.replace(/[\\/]+$/, '');
    return repoName ? `${cleanedParent}${separator}${repoName}` : cleanedParent;
  };

  const handleUrlChange = (nextUrl: string) => {
    setRemoteUrl(nextUrl);
    if (error) setError(null);

    const detected = detectProviderHint(nextUrl, gitEnv?.connectedProviders);
    if (detected !== 'auto') {
      setProviderHint(detected);
    }

    if (!destEditedManually && defaultHomeDir) {
      const separator = defaultHomeDir.includes('\\') ? '\\' : '/';
      const baseProjects = `${defaultHomeDir.replace(/[\\/]+$/, '')}${separator}projects`;
      const suggested = applySuggestedPath(baseProjects, nextUrl);
      if (deriveRepoFolderName(nextUrl)) {
        setDestinationDir(suggested);
      }
    }
  };

  const handleBrowse = async () => {
    setError(null);
    try {
      const parentDir = await onBrowseDirectory();
      if (!parentDir) return;
      setDestEditedManually(true);
      setDestinationDir(applySuggestedPath(parentDir, remoteUrl));
    } catch (err: any) {
      if (onListDirectory) {
        setIsFallbackPickerOpen(true);
      } else {
        setError(err?.message || 'Unable to open folder picker.');
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!isValidCloneUrl(remoteUrl)) {
      setError('Enter a valid Git repository URL starting with https://, http://, ssh://, or git@.');
      return;
    }
    if (!destinationDir.trim()) {
      setError('Choose or enter a destination directory for the cloned repository.');
      return;
    }

    setIsCloning(true);
    try {
      const project = await onClone(
        remoteUrl.trim(),
        destinationDir.trim(),
        branch.trim() || undefined,
        providerHint === 'auto' ? undefined : providerHint
      );
      onClonedSuccess(project);
    } catch (err: any) {
      setError(typeof err === 'string' ? err : err?.message || 'Repository clone failed.');
    } finally {
      setIsCloning(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="clone-modal-title"
    >
      <div className="w-full max-w-lg bg-app-surface border border-app-border rounded-2xl p-6 sm:p-7 shadow-2xl text-text-primary">
        <div className="flex items-center justify-between mb-4">
          <h2 id="clone-modal-title" className="text-xl font-bold text-text-primary">
            Clone repository from URL
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={isCloning}
            className="p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-app-elevated transition-colors cursor-pointer"
            aria-label="Close clone dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-sm text-text-secondary mb-4">
          Clone a remote Git repository to any local directory outside Bankai and index it for policy-aware exploration.
        </p>

        {gitEnv && (
          <div className="mb-4 px-3.5 py-2 rounded-xl bg-app-editor border border-app-border flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-2 text-text-secondary">
              <Terminal className="w-3.5 h-3.5 text-[#598cf2]" />
              {gitEnv.gitInstalled
                ? `Detected ${gitEnv.gitVersion || 'git'}`
                : 'Git CLI not detected on PATH'}
            </span>
            {gitEnv.userName && (
              <span className="text-text-muted font-mono truncate max-w-[180px]">
                {gitEnv.userName}
              </span>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="clone-remote-url"
              className="block text-xs font-semibold uppercase tracking-wider text-text-muted mb-2"
            >
              REPOSITORY URL
            </label>
            <input
              id="clone-remote-url"
              type="text"
              value={remoteUrl}
              onChange={(e) => handleUrlChange(e.target.value)}
              placeholder="https://github.com/bitcoin/bitcoin.git"
              disabled={isCloning}
              className="w-full px-4 py-3 rounded-xl bg-app-editor border border-app-border text-text-primary text-sm font-mono focus:outline-none focus:border-[#598cf2]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="clone-provider-hint"
                className="block text-xs font-semibold uppercase tracking-wider text-text-muted mb-2"
              >
                GIT FORGE / PROVIDER
              </label>
              <select
                id="clone-provider-hint"
                value={providerHint}
                onChange={(e) => setProviderHint(e.target.value)}
                disabled={isCloning}
                className="w-full px-3.5 py-2.5 rounded-xl bg-app-editor border border-app-border text-text-primary text-sm focus:outline-none focus:border-[#598cf2]"
              >
                <option value="auto">Auto-detect from URL</option>
                <option value="github">GitHub</option>
                <option value="gitlab">GitLab</option>
                <option value="forgejo">Forgejo / Gitea</option>
                <option value="local">Other Git remote</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="clone-branch"
                className="block text-xs font-semibold uppercase tracking-wider text-text-muted mb-2 flex items-center gap-1.5"
              >
                <GitBranch className="w-3.5 h-3.5" />
                <span>BRANCH (OPTIONAL)</span>
              </label>
              <input
                id="clone-branch"
                type="text"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                placeholder="Default branch"
                disabled={isCloning}
                className="w-full px-3.5 py-2.5 rounded-xl bg-app-editor border border-app-border text-text-primary text-sm font-mono focus:outline-none focus:border-[#598cf2]"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="clone-destination-dir"
              className="block text-xs font-semibold uppercase tracking-wider text-text-muted mb-2"
            >
              DESTINATION FOLDER
            </label>
            <div className="flex items-center gap-2">
              <input
                id="clone-destination-dir"
                type="text"
                value={destinationDir}
                onChange={(e) => {
                  setDestEditedManually(true);
                  setDestinationDir(e.target.value);
                  if (error) setError(null);
                }}
                placeholder={
                  defaultHomeDir ? `${defaultHomeDir}/projects/repo` : '/home/user/projects/bitcoin'
                }
                disabled={isCloning}
                className="flex-1 px-4 py-3 rounded-xl bg-app-editor border border-app-border text-text-primary text-sm font-mono focus:outline-none focus:border-[#598cf2]"
              />
              <button
                type="button"
                onClick={handleBrowse}
                disabled={isCloning}
                className="px-3.5 py-3 rounded-xl bg-app-elevated hover:bg-app-elevated border border-app-border text-sm font-medium text-text-secondary flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
              >
                <FolderOpen className="w-4 h-4" />
                <span>Browse</span>
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-950/40 border border-rose-800/60 flex items-start gap-2.5 text-rose-300 text-xs sm:text-sm"
            >
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={isCloning}
              className="px-5 py-2.5 rounded-xl bg-app-elevated hover:bg-app-elevated border border-app-border text-text-primary text-sm font-medium transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isCloning}
              className="px-6 py-2.5 rounded-xl bg-[#4b7beb] hover:bg-[#3d6bd6] text-white text-sm font-semibold flex items-center gap-2 transition-all shadow-md cursor-pointer disabled:opacity-60"
            >
              {isCloning && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{isCloning ? 'Cloning repository...' : 'Clone & Open'}</span>
            </button>
          </div>
        </form>
      </div>

      {onListDirectory && (
        <FolderPickerModal
          isOpen={isFallbackPickerOpen}
          title="Choose Parent Folder for Clone"
          onClose={() => setIsFallbackPickerOpen(false)}
          onListDirectory={onListDirectory}
          onSelectFolder={(selectedParent) => {
            setDestEditedManually(true);
            setDestinationDir(applySuggestedPath(selectedParent, remoteUrl));
          }}
        />
      )}
    </div>
  );
};
