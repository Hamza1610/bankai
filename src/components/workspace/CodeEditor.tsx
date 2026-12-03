import React, { useEffect, useRef, useState } from 'react';
import {
  Edit3,
  Eye,
  FileCode2,
  Save,
  Search,
  Sparkles,
  Terminal as TerminalIcon,
  X,
} from 'lucide-react';
import type { HighlightRange, OpenEditorTab } from '@/features/workspace/types';
import { LivePtyTerminal } from './LivePtyTerminal';

interface CodeEditorProps {
  tabs: OpenEditorTab[];
  activeFilePath: string | null;
  highlightRange: HighlightRange | null;
  scrollRequest?: { relativePath: string; line: number; seq: number } | null;
  fontSizePx?: number;
  projectPath?: string;
  theme?: 'dark' | 'light';
  findInFileOpen: boolean;
  onCloseFindInFile: () => void;
  onSelectTab: (relativePath: string) => void;
  onCloseTab: (relativePath: string) => void;
  onChangeContent: (relativePath: string, nextContent: string) => void;
  onSaveFile: (relativePath: string) => void;
  onSelectLineRange: (relativePath: string, startLine: number, endLine: number) => void;
  onAskPartnerSelection?: (relativePath: string, startLine: number, endLine: number) => void;
}

export const CodeEditor: React.FC<CodeEditorProps> = ({
  tabs,
  activeFilePath,
  highlightRange,
  scrollRequest,
  fontSizePx = 14,
  projectPath = '',
  theme = 'dark',
  findInFileOpen,
  onCloseFindInFile,
  onSelectTab,
  onCloseTab,
  onChangeContent,
  onSaveFile,
  onSelectLineRange,
  onAskPartnerSelection,
}) => {
  const activeTab = tabs.find((t) => t.relativePath === activeFilePath) || null;
  const [isEditMode, setIsEditMode] = useState(false);
  const [selectionAnchor, setSelectionAnchor] = useState<number | null>(null);
  const [findQuery, setFindQuery] = useState('');
  const lineRefs = useRef<Record<number, HTMLDivElement | null>>({});

  // Scroll cleanly to target line on navigation or synchronized AI action
  useEffect(() => {
    if (!activeTab) return;
    let targetLine: number | null = null;
    if (scrollRequest && scrollRequest.relativePath === activeTab.relativePath) {
      targetLine = scrollRequest.line;
    } else if (highlightRange && highlightRange.relativePath === activeTab.relativePath) {
      targetLine = highlightRange.startLine;
    }

    if (targetLine !== null) {
      const el = lineRefs.current[targetLine];
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    }
  }, [activeTab?.relativePath, highlightRange, scrollRequest]);

  if (!activeTab) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center bg-app-editor text-center px-6 select-none">
        <FileCode2 className="w-10 h-10 text-[#333d50] mb-3" />
        <p className="text-sm font-medium text-text-secondary">No file open in editor</p>
        <p className="text-xs text-text-muted mt-1">
          Select a file from Explorer or press <span className="font-mono text-text-primary">Ctrl+P</span> to quick-open.
        </p>
      </div>
    );
  }

  const lines = activeTab.content.split('\n');
  const breadcrumbs = activeTab.relativePath.split('/');
  const activeHighlight =
    highlightRange && highlightRange.relativePath === activeTab.relativePath
      ? highlightRange
      : null;

  const handleLineClick = (lineNum: number, shiftKey: boolean) => {
    if (shiftKey && selectionAnchor !== null) {
      const start = Math.min(selectionAnchor, lineNum);
      const end = Math.max(selectionAnchor, lineNum);
      onSelectLineRange(activeTab.relativePath, start, end);
    } else {
      setSelectionAnchor(lineNum);
      onSelectLineRange(activeTab.relativePath, lineNum, lineNum);
    }
  };

  const lowerFind = findQuery.trim().toLowerCase();

  return (
    <div className="flex-1 flex flex-col bg-app-editor overflow-hidden min-h-0">
      {/* Multi-Tab Strip */}
      <div
        role="tablist"
        aria-label="Open file tabs"
        className="h-9 bg-app-surface border-b border-app-border flex items-center overflow-x-auto shrink-0 select-none"
      >
        {tabs.map((tab) => {
          const isSelected = tab.relativePath === activeTab.relativePath;
          return (
            <div
              key={tab.relativePath}
              role="tab"
              aria-selected={isSelected}
              onClick={() => onSelectTab(tab.relativePath)}
              className={`h-full px-3.5 flex items-center gap-2 border-r border-app-border text-xs cursor-pointer shrink-0 group transition-colors ${
                isSelected
                  ? 'bg-app-editor text-text-primary font-medium border-t-2 border-t-[#598cf2]'
                  : 'bg-app-surface text-text-muted hover:text-text-primary hover:bg-app-elevated/60'
              }`}
            >
              <span className="truncate max-w-[160px] flex items-center gap-1.5">
                {tab.kind === 'terminal' && <TerminalIcon className="w-3.5 h-3.5 text-[#598cf2]" />}
                <span>{tab.fileName}</span>
              </span>
              {tab.isDirty && (
                <span title="Unsaved changes" className="w-2 h-2 rounded-full bg-amber-400" />
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onCloseTab(tab.relativePath);
                }}
                aria-label={`Close tab ${tab.fileName}`}
                className="p-0.5 rounded hover:bg-app-elevated text-text-muted hover:text-text-primary opacity-70 group-hover:opacity-100 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          );
        })}
      </div>

      {activeTab.kind === 'terminal' ? (
        <LivePtyTerminal
          projectPath={projectPath}
          fontSizePx={fontSizePx}
          theme={theme}
        />
      ) : (
        <>
          {/* Breadcrumbs & Actions Strip */}
          <div className="h-8 bg-app-editor border-b border-app-border px-4 flex items-center justify-between text-xs text-text-muted shrink-0">
        <div className="flex items-center gap-1.5 font-mono truncate">
          {breadcrumbs.map((seg, i) => (
            <React.Fragment key={`${seg}-${i}`}>
              {i > 0 && <span className="text-[#525b6e]">/</span>}
              <span className={i === breadcrumbs.length - 1 ? 'text-text-secondary' : ''}>{seg}</span>
            </React.Fragment>
          ))}
          {activeHighlight && (
            <span className="ml-2 px-2 py-0.5 rounded bg-accent-blue/15 text-accent-blue border border-accent-blue/30 text-[11px]">
              lines {activeHighlight.startLine}–{activeHighlight.endLine}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {activeHighlight && onAskPartnerSelection && (
            <button
              type="button"
              onClick={() =>
                onAskPartnerSelection(
                  activeTab.relativePath,
                  activeHighlight.startLine,
                  activeHighlight.endLine
                )
              }
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-app-elevated hover:bg-[#2a406c] hover:text-white text-accent-blue text-[11px] cursor-pointer"
            >
              <Sparkles className="w-3 h-3" />
              <span>Ask Partner</span>
            </button>
          )}

          {activeTab.isDirty && (
            <button
              type="button"
              onClick={() => onSaveFile(activeTab.relativePath)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#4b7beb] hover:bg-[#3d6bd6] text-white text-[11px] font-medium cursor-pointer"
            >
              <Save className="w-3 h-3" />
              <span>Save</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsEditMode((prev) => !prev)}
            title={isEditMode ? 'Switch to line selection & highlight view' : 'Edit file text'}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-app-surface hover:bg-app-elevated border border-app-border text-text-secondary text-[11px] cursor-pointer"
          >
            {isEditMode ? (
              <>
                <Eye className="w-3 h-3" />
                <span>Inspect</span>
              </>
            ) : (
              <>
                <Edit3 className="w-3 h-3" />
                <span>Edit</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Inline Find-in-File Strip */}
      {findInFileOpen && (
        <div className="px-4 py-1.5 bg-app-surface border-b border-app-border flex items-center gap-2 shrink-0">
          <Search className="w-3.5 h-3.5 text-text-muted" />
          <input
            type="text"
            value={findQuery}
            onChange={(e) => setFindQuery(e.target.value)}
            placeholder="Find in current file..."
            autoFocus
            className="flex-1 bg-app-editor border border-app-border rounded px-2.5 py-1 text-xs font-mono text-text-primary focus:outline-none focus:border-[#598cf2]"
          />
          <button
            type="button"
            onClick={() => {
              setFindQuery('');
              onCloseFindInFile();
            }}
            aria-label="Close find in file"
            className="p-1 text-text-muted hover:text-text-primary cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Code Viewport */}
      {isEditMode ? (
        <textarea
          aria-label={`Edit ${activeTab.fileName}`}
          value={activeTab.content}
          onChange={(e) => onChangeContent(activeTab.relativePath, e.target.value)}
          style={{ fontSize: `${fontSizePx}px`, lineHeight: 1.5 }}
          spellCheck={false}
          className="flex-1 w-full bg-app-editor text-text-primary font-mono p-4 resize-none focus:outline-none overflow-auto"
        />
      ) : (
        <div
          style={{ fontSize: `${fontSizePx}px`, lineHeight: 1.5 }}
          className="flex-1 overflow-auto font-mono py-2 select-text"
        >
          {lines.map((lineText, idx) => {
            const lineNum = idx + 1;
            const isHighlighted =
              activeHighlight !== null &&
              lineNum >= activeHighlight.startLine &&
              lineNum <= activeHighlight.endLine;
            const isFindMatch =
              lowerFind.length > 0 && lineText.toLowerCase().includes(lowerFind);

            return (
              <div
                key={lineNum}
                ref={(el) => {
                  lineRefs.current[lineNum] = el;
                }}
                onClick={(e) => handleLineClick(lineNum, e.shiftKey)}
                data-highlighted={isHighlighted ? 'true' : 'false'}
                className={`flex items-start px-3 cursor-pointer transition-colors ${
                  isHighlighted
                    ? 'bg-[#4066b3]/75 text-white border-l-2 border-l-[#7aa8ff]'
                    : isFindMatch
                    ? 'bg-amber-500/25 text-text-primary'
                    : 'hover:bg-app-surface/70 text-text-secondary'
                }`}
              >
                <span
                  style={{ fontSize: `${Math.max(11, fontSizePx - 1)}px`, lineHeight: 1.5 }}
                  className="w-11 pr-4 text-right text-text-muted select-none shrink-0"
                >
                  {lineNum}
                </span>
                <pre className="whitespace-pre-wrap break-all flex-1">
                  {lineText.length > 0 ? lineText : ' '}
                </pre>
              </div>
            );
          })}
        </div>
      )}
        </>
      )}
    </div>
  );
};
