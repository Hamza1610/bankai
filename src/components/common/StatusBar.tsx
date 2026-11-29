import React from 'react';
import { ShieldCheck, GitBranch, Sparkles, UserCheck } from 'lucide-react';

interface StatusBarProps {
  policy?: string;
  branch?: string;
  model?: string;
  level?: string;
  indexStatus?: string;
  encoding?: string;
  lineEnding?: string;
  onOpenProject?: () => void;
  onOpenSettings?: () => void;
}

export const StatusBar: React.FC<StatusBarProps> = ({
  policy = 'Strict AI policy',
  branch = 'main',
  model = 'Claude Sonnet',
  level = 'New contributor',
  indexStatus = 'Index ready',
  encoding = 'UTF-8',
  lineEnding = 'LF',
  onOpenProject,
  onOpenSettings,
}) => {
  return (
    <div className="h-6.5 bg-app-surface border-t border-app-border flex items-center justify-between px-3 text-[12px] select-none text-text-muted">
      {/* Left side items */}
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-1.5 text-accent-cyan font-medium">
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>{policy}</span>
        </div>

        <span className="text-app-border">|</span>

        <span className="text-text-secondary">{indexStatus}</span>

        <span className="text-app-border">|</span>

        <div className="flex items-center gap-1 text-text-secondary">
          <GitBranch className="w-3.5 h-3.5" />
          <span>{branch}</span>
        </div>
      </div>

      {/* Right side items */}
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-1 text-accent-blue font-medium">
          <Sparkles className="w-3.5 h-3.5" />
          <span>{model}</span>
        </div>

        <span className="text-app-border">|</span>

        <div className="flex items-center gap-1 text-text-secondary">
          <UserCheck className="w-3.5 h-3.5" />
          <span>{level}</span>
        </div>

        <span className="text-app-border">|</span>

        <span>{encoding}</span>
        <span>{lineEnding}</span>

        {onOpenProject && (
          <>
            <span className="text-app-border">|</span>
            <button
              onClick={onOpenProject}
              className="hover:text-text-primary transition-colors"
            >
              Open project
            </button>
          </>
        )}

        {onOpenSettings && (
          <>
            <span className="text-app-border">|</span>
            <button
              onClick={onOpenSettings}
              className="hover:text-text-primary transition-colors"
            >
              Settings
            </button>
          </>
        )}
      </div>
    </div>
  );
};
