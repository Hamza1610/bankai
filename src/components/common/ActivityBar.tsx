import React from 'react';
import {
  Blocks,
  BugPlay,
  Files,
  FlaskConical,
  GitBranch,
  Monitor,
  Search,
  Settings,
} from 'lucide-react';

export type ActivityTab =
  | 'explorer'
  | 'search'
  | 'source-control'
  | 'debug'
  | 'remote'
  | 'extensions'
  | 'testing'
  | 'settings';

interface ActivityBarProps {
  activeTab: ActivityTab;
  sidebarOpen?: boolean;
  onTabChange: (tab: ActivityTab) => void;
  onOpenSettings: () => void;
}

export const ActivityBar: React.FC<ActivityBarProps> = ({
  activeTab,
  sidebarOpen = true,
  onTabChange,
  onOpenSettings,
}) => {
  const topTabs = [
    { id: 'explorer' as ActivityTab, icon: Files, label: 'Explorer' },
    { id: 'search' as ActivityTab, icon: Search, label: 'Search' },
    { id: 'source-control' as ActivityTab, icon: GitBranch, label: 'Source Control' },
    { id: 'debug' as ActivityTab, icon: BugPlay, label: 'Run & Debug' },
    { id: 'remote' as ActivityTab, icon: Monitor, label: 'Remote Explorer' },
    { id: 'extensions' as ActivityTab, icon: Blocks, label: 'Extensions' },
    { id: 'testing' as ActivityTab, icon: FlaskConical, label: 'Testing' },
  ];

  return (
    <div className="w-12 bg-app-surface border-r border-app-border flex flex-col items-center justify-between py-2 select-none z-10 shrink-0">
      <div className="flex flex-col items-center gap-1">
        {topTabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id && sidebarOpen;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              title={tab.label}
              aria-label={tab.label}
              aria-pressed={isActive}
              className={`w-10 h-10 rounded-md flex items-center justify-center transition-colors relative cursor-pointer ${
                isActive
                  ? 'text-accent-blue bg-app-elevated'
                  : 'text-text-muted hover:text-text-primary hover:bg-app-elevated/60'
              }`}
            >
              {isActive && (
                <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 bg-accent-blue rounded-r" />
              )}
              <Icon className="w-5 h-5" />
            </button>
          );
        })}
      </div>

      <div className="flex flex-col items-center gap-1">
        <button
          type="button"
          onClick={onOpenSettings}
          title="Settings"
          aria-label="Settings"
          className="w-10 h-10 rounded-md flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-app-elevated/60 transition-colors cursor-pointer"
        >
          <Settings className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
};
