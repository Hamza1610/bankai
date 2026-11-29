import React from 'react';

interface TopMenuBarProps {
  repo?: string;
  onOpenSettings?: () => void;
}

export const TopMenuBar: React.FC<TopMenuBarProps> = ({ repo = 'bitcoin/bitcoin' }) => {
  const menus = ['File', 'Edit', 'Selection', 'View', 'Go', 'Terminal', 'Help'];

  return (
    <div className="h-9 bg-app-surface border-b border-app-border flex items-center justify-between px-3 text-[13px] select-none">
      <div className="flex items-center gap-1">
        <span className="font-bold tracking-tight text-text-primary mr-2">Bankai</span>
        {menus.map((menu) => (
          <button
            key={menu}
            className="px-2.5 py-1 rounded text-text-secondary hover:text-text-primary hover:bg-app-elevated transition-colors"
          >
            {menu}
          </button>
        ))}
      </div>

      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2 px-3 py-1 rounded-md bg-app-editor border border-app-border text-text-secondary text-xs">
          <span className="text-text-primary font-medium">{repo}</span>
          <span className="text-text-muted">Open Source Contribution Environment</span>
        </div>
      </div>
    </div>
  );
};
