import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowUp,
  Folder,
  GitBranch,
  Home,
  Loader2,
  X,
} from 'lucide-react';
import type { DirectoryListing } from '@/features/backend/types';

interface FolderPickerModalProps {
  isOpen: boolean;
  title?: string;
  onClose: () => void;
  onListDirectory: (path?: string) => Promise<DirectoryListing>;
  onSelectFolder: (selectedPath: string) => void;
}

export const FolderPickerModal: React.FC<FolderPickerModalProps> = ({
  isOpen,
  title = 'Select Folder',
  onClose,
  onListDirectory,
  onSelectFolder,
}) => {
  const [listing, setListing] = useState<DirectoryListing | null>(null);
  const [pathInput, setPathInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const navigateTo = useCallback(
    async (targetPath?: string) => {
      setIsLoading(true);
      setError(null);
      try {
        const res = await onListDirectory(targetPath);
        setListing(res);
        setPathInput(res.currentPath);
      } catch (err: any) {
        setError(typeof err === 'string' ? err : err?.message || 'Unable to read directory.');
      } finally {
        setIsLoading(false);
      }
    },
    [onListDirectory]
  );

  useEffect(() => {
    if (isOpen) {
      void navigateTo(undefined);
    }
  }, [isOpen, navigateTo]);

  if (!isOpen) return null;

  const handleGoPath = (e: React.FormEvent) => {
    e.preventDefault();
    if (pathInput.trim()) {
      void navigateTo(pathInput.trim());
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="w-full max-w-2xl bg-app-surface border border-app-border rounded-2xl p-6 shadow-2xl text-text-primary flex flex-col max-h-[85vh]">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold text-text-primary">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-app-elevated cursor-pointer"
            aria-label="Close folder browser"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleGoPath} className="flex items-center gap-2 mb-3">
          <button
            type="button"
            onClick={() => void navigateTo(undefined)}
            title="Home directory"
            className="p-2.5 rounded-xl bg-app-editor border border-app-border text-text-muted hover:text-text-primary cursor-pointer"
          >
            <Home className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={!listing?.parentPath || isLoading}
            onClick={() => listing?.parentPath && void navigateTo(listing.parentPath)}
            title="Up one directory"
            className="p-2.5 rounded-xl bg-app-editor border border-app-border text-text-muted hover:text-text-primary disabled:opacity-40 cursor-pointer"
          >
            <ArrowUp className="w-4 h-4" />
          </button>
          <input
            type="text"
            value={pathInput}
            onChange={(e) => setPathInput(e.target.value)}
            placeholder="Enter any local directory path..."
            className="flex-1 px-3.5 py-2.5 rounded-xl bg-app-editor border border-app-border text-text-primary text-sm font-mono focus:outline-none focus:border-[#598cf2]"
          />
          <button
            type="submit"
            disabled={isLoading}
            className="px-4 py-2.5 rounded-xl bg-app-elevated hover:bg-app-elevated border border-app-border text-sm font-medium cursor-pointer"
          >
            Go
          </button>
        </form>

        {error && (
          <div
            role="alert"
            className="mb-3 p-3 rounded-xl bg-rose-950/40 border border-rose-800/60 flex items-center gap-2 text-rose-300 text-xs"
          >
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex-1 overflow-y-auto rounded-xl bg-app-editor border border-app-border divide-y divide-[#1f2430] min-h-[240px]">
          {isLoading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-sm text-text-muted">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Loading directories...</span>
            </div>
          ) : !listing || listing.entries.length === 0 ? (
            <div className="py-12 text-center text-sm text-text-muted">
              No subdirectories found in this folder.
            </div>
          ) : (
            listing.entries.map((entry) => (
              <button
                key={entry.fullPath}
                type="button"
                onClick={() => void navigateTo(entry.fullPath)}
                className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-app-elevated transition-colors text-left cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Folder className="w-4 h-4 text-[#598cf2] shrink-0" />
                  <span className="text-sm text-text-primary truncate">{entry.name}</span>
                </div>
                {entry.isGitRepo && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-950/50 text-emerald-400 border border-emerald-800/50 shrink-0">
                    <GitBranch className="w-3 h-3" />
                    Git repo
                  </span>
                )}
              </button>
            ))
          )}
        </div>

        <div className="mt-4 flex items-center justify-between gap-3">
          <span className="text-xs text-text-muted font-mono truncate">
            {listing?.currentPath || pathInput}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-app-elevated hover:bg-app-elevated border border-app-border text-sm font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!pathInput.trim() || isLoading}
              onClick={() => {
                onSelectFolder(pathInput.trim());
                onClose();
              }}
              className="px-5 py-2 rounded-xl bg-[#4b7beb] hover:bg-[#3d6bd6] text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              Use This Folder
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
