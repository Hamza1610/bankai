import React, { useEffect, useRef, useState } from 'react';
import { FolderOpen, PanelRightClose, PanelRightOpen, Settings } from 'lucide-react';

export type TopMenuActionId =
  | 'open-project'
  | 'quick-open'
  | 'save-file'
  | 'close-tab'
  | 'settings'
  | 'revert-file'
  | 'find-in-file'
  | 'find-in-workspace'
  | 'select-all-lines'
  | 'ask-selection'
  | 'toggle-sidebar'
  | 'toggle-ai-panel'
  | 'toggle-terminal'
  | 'zoom-in'
  | 'zoom-out'
  | 'go-to-symbol'
  | 'go-to-line'
  | 'new-terminal'
  | 'clear-terminal'
  | 'run-reindex'
  | 'policy-guide'
  | 'about';

interface MenuItemDef {
  id: TopMenuActionId;
  label: string;
  shortcut?: string;
}

const MENU_DEFINITIONS: Record<string, MenuItemDef[]> = {
  File: [
    { id: 'open-project', label: 'Open Project / Switch Repo...' },
    { id: 'quick-open', label: 'Open File...', shortcut: 'Ctrl+P' },
    { id: 'save-file', label: 'Save Active File', shortcut: 'Ctrl+S' },
    { id: 'close-tab', label: 'Close Active Tab' },
    { id: 'settings', label: 'Settings' },
  ],
  Edit: [
    { id: 'revert-file', label: 'Revert Active File' },
    { id: 'find-in-file', label: 'Find in File', shortcut: 'Ctrl+F' },
    { id: 'find-in-workspace', label: 'Find in Workspace', shortcut: 'Ctrl+Shift+F' },
  ],
  Selection: [
    { id: 'select-all-lines', label: 'Select All Lines' },
    { id: 'ask-selection', label: 'Ask AI Partner About Selection' },
  ],
  View: [
    { id: 'toggle-sidebar', label: 'Toggle Primary Sidebar', shortcut: 'Ctrl+B' },
    { id: 'toggle-ai-panel', label: 'Toggle AI Partner Panel' },
    { id: 'toggle-terminal', label: 'Toggle Terminal Panel', shortcut: 'Ctrl+`' },
    { id: 'zoom-in', label: 'Zoom In Editor Font' },
    { id: 'zoom-out', label: 'Zoom Out Editor Font' },
  ],
  Go: [
    { id: 'quick-open', label: 'Go to File...', shortcut: 'Ctrl+P' },
    { id: 'go-to-symbol', label: 'Go to Indexed Symbol...', shortcut: 'Ctrl+Shift+O' },
    { id: 'go-to-line', label: 'Go to Line...', shortcut: 'Ctrl+G' },
  ],
  Terminal: [
    { id: 'new-terminal', label: 'New Terminal Session' },
    { id: 'clear-terminal', label: 'Clear Terminal' },
    { id: 'run-reindex', label: 'Re-index Workspace Symbols' },
  ],
  Help: [
    { id: 'policy-guide', label: 'Contribution Policy & Authorship Rules' },
    { id: 'about', label: 'About Bankai' },
  ],
};

interface TopMenuBarProps {
  repo?: string;
  aiPanelOpen?: boolean;
  onMenuAction?: (action: TopMenuActionId) => void;
  onOpenProject?: () => void;
  onOpenSettings?: () => void;
  onToggleAiPanel?: () => void;
}

export const TopMenuBar: React.FC<TopMenuBarProps> = ({
  repo = 'bitcoin/bitcoin',
  aiPanelOpen = true,
  onMenuAction,
  onOpenProject,
  onOpenSettings,
  onToggleAiPanel,
}) => {
  const menus = Object.keys(MENU_DEFINITIONS);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  const triggerAction = (action: TopMenuActionId) => {
    setOpenMenu(null);
    if (action === 'open-project' && onOpenProject) {
      onOpenProject();
      return;
    }
    if (action === 'settings' && onOpenSettings) {
      onOpenSettings();
      return;
    }
    if (action === 'toggle-ai-panel' && onToggleAiPanel) {
      onToggleAiPanel();
      return;
    }
    onMenuAction?.(action);
  };

  return (
    <div
      ref={barRef}
      className="h-9 bg-app-surface border-b border-app-border flex items-center justify-between px-3 text-[13px] select-none relative z-30"
    >
      {/* Left Interactive Application Menus */}
      <div className="flex items-center gap-0.5">
        <span className="font-bold tracking-tight text-text-primary mr-2">Bankai</span>
        {menus.map((menu) => {
          const isOpen = openMenu === menu;
          return (
            <div key={menu} className="relative">
              <button
                type="button"
                aria-expanded={isOpen}
                aria-haspopup="menu"
                onClick={() => setOpenMenu(isOpen ? null : menu)}
                onMouseEnter={() => {
                  if (openMenu !== null) {
                    setOpenMenu(menu);
                  }
                }}
                className={`px-2.5 py-1 rounded transition-colors cursor-pointer ${
                  isOpen
                    ? 'bg-app-elevated text-text-primary'
                    : 'text-text-secondary hover:text-text-primary hover:bg-app-elevated'
                }`}
              >
                {menu}
              </button>

              {isOpen && (
                <div
                  role="menu"
                  aria-label={`${menu} menu`}
                  className="absolute left-0 top-full mt-1 w-64 rounded-xl bg-[#1f2430] border border-[#2b3548] shadow-2xl py-1.5 z-50"
                >
                  {MENU_DEFINITIONS[menu].map((item) => (
                    <button
                      key={`${menu}-${item.id}`}
                      type="button"
                      role="menuitem"
                      onClick={() => triggerAction(item.id)}
                      className="w-full px-3.5 py-1.5 text-left text-xs text-[#d1d5db] hover:bg-[#2a406c] hover:text-white flex items-center justify-between gap-3 cursor-pointer"
                    >
                      <span>{item.label}</span>
                      {item.shortcut && (
                        <span className="text-[11px] font-mono text-[#878fa1]">{item.shortcut}</span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Center Active Repo Badge */}
      <div className="hidden md:flex items-center gap-2 px-3 py-1 rounded-md bg-app-editor border border-app-border text-text-secondary text-xs">
        <span className="text-text-primary font-medium">{repo}</span>
        <span className="text-text-muted">Open Source Contribution Environment</span>
      </div>

      {/* Right Workspace Actions */}
      <div className="flex items-center gap-2">
        {onOpenProject && (
          <button
            type="button"
            onClick={onOpenProject}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs text-text-secondary hover:text-text-primary hover:bg-app-elevated transition-colors cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span>Open project</span>
          </button>
        )}

        {onOpenSettings && (
          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs text-text-secondary hover:text-text-primary hover:bg-app-elevated transition-colors cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Settings</span>
          </button>
        )}

        {onToggleAiPanel && (
          <button
            type="button"
            onClick={onToggleAiPanel}
            title={aiPanelOpen ? 'Hide AI Partner panel' : 'Show AI Partner panel'}
            aria-label={aiPanelOpen ? 'Hide AI Partner panel' : 'Show AI Partner panel'}
            className={`p-1.5 rounded-md transition-colors cursor-pointer ${
              aiPanelOpen
                ? 'text-[#598cf2] bg-app-elevated'
                : 'text-text-muted hover:text-text-primary hover:bg-app-elevated'
            }`}
          >
            {aiPanelOpen ? (
              <PanelRightClose className="w-4 h-4" />
            ) : (
              <PanelRightOpen className="w-4 h-4" />
            )}
          </button>
        )}
      </div>
    </div>
  );
};
