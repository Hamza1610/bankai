import React from 'react';
import {
  Files,
  Search,
  GitBranch,
  PlayCircle,
  Network,
  Package,
  CheckCircle2,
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
  onTabChange: (tab: ActivityTab) => void;
  onOpenSettings: () => void;
}

export const ActivityBar: React.FC<ActivityBarProps> = ({
  activeTab,
  onTabChange,
  onOpenSettings,
}) => {
  const topTabs = [
    { id: 'explorer' as ActivityTab, icon: Files, label: 'Explorer' },
    { id: 'search' as ActivityTab, icon: Search, label: 'Search' },
    { id: 'source-control' as ActivityTab, icon: GitBranch, label: 'Source Control' },
    { id: 'debug' as ActivityTab, icon: PlayCircle, label: 'Run & Debug' },
    { id: 'remote' as ActivityTab, icon: Network, label: 'Remote' },
    { id: 'extensions' as ActivityTab, icon: Package, label: 'Extensions' },
    { id: 'testing' as ActivityTab, icon: CheckCircle2, label: 'Testing' },
  ];

  return (
    <div className="w-12 bg-app-surface border-r border-app-border flex flex-col items-center justify-between py-2 select-none z-10">
      <div className="flex flex-col items-center gap-1">
        {topTabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => onTabChange(tab.id)}
              title={tab.label}
              className={`w-10 h-10 rounded-md flex items-center justify-center transition-colors relative ${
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
          onClick={onOpenSettings}
          title="Settings"
          className="w-10 h-10 rounded-md flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-app-elevated/60 transition-colors"
        >
          <Settings className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
};
