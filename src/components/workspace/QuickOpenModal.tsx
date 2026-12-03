import React, { useEffect, useState } from 'react';
import { Code2, FileCode2, Hash, Search, X } from 'lucide-react';
import type { FileTreeNode, IndexedSymbolRecord } from '@/features/backend/types';

export type QuickOpenMode = 'file' | 'symbol' | 'line';

interface QuickOpenModalProps {
  mode: QuickOpenMode | null;
  fileTree: FileTreeNode[];
  onClose: () => void;
  onSelectFile: (relativePath: string, line?: number) => void;
  onQuerySymbols: (query: string) => Promise<IndexedSymbolRecord[]>;
}

function flattenFiles(nodes: FileTreeNode[]): string[] {
  const out: string[] = [];
  for (const node of nodes) {
    if (node.isDir) {
      out.push(...flattenFiles(node.children));
    } else {
      out.push(node.relativePath);
    }
  }
  return out;
}

export const QuickOpenModal: React.FC<QuickOpenModalProps> = ({
  mode,
  fileTree,
  onClose,
  onSelectFile,
  onQuerySymbols,
}) => {
  const [query, setQuery] = useState('');
  const [symbols, setSymbols] = useState<IndexedSymbolRecord[]>([]);

  useEffect(() => {
    setQuery('');
    setSymbols([]);
  }, [mode]);

  useEffect(() => {
    if (mode !== 'symbol') return;
    let active = true;
    void (async () => {
      const res = await onQuerySymbols(query);
      if (active) setSymbols(res);
    })();
    return () => {
      active = false;
    };
  }, [mode, query, onQuerySymbols]);

  if (!mode) return null;

  const allFiles = flattenFiles(fileTree);
  const filteredFiles = allFiles
    .filter((f) => f.toLowerCase().includes(query.trim().toLowerCase()))
    .slice(0, 40);

  const handleLineSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseInt(query.trim(), 10);
    if (!Number.isNaN(parsed) && parsed >= 1) {
      onSelectFile('', parsed);
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 pt-20 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Quick Open"
    >
      <div className="w-full max-w-xl bg-app-surface border border-app-border rounded-2xl shadow-2xl overflow-hidden text-text-primary">
        <div className="px-4 py-3 border-b border-app-border flex items-center gap-2.5">
          {mode === 'file' ? (
            <Search className="w-4 h-4 text-[#598cf2]" />
          ) : mode === 'symbol' ? (
            <Code2 className="w-4 h-4 text-[#598cf2]" />
          ) : (
            <Hash className="w-4 h-4 text-[#598cf2]" />
          )}

          {mode === 'line' ? (
            <form onSubmit={handleLineSubmit} className="flex-1 flex items-center gap-2">
              <input
                type="number"
                min={1}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Type a line number and press Enter..."
                autoFocus
                className="flex-1 bg-transparent text-sm font-mono text-text-primary focus:outline-none"
              />
              <button
                type="submit"
                className="px-3 py-1 rounded bg-[#4b7beb] text-white text-xs font-semibold cursor-pointer"
              >
                Jump
              </button>
            </form>
          ) : (
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                mode === 'file'
                  ? 'Type a file name to open...'
                  : 'Search indexed symbols across repository...'
              }
              autoFocus
              className="flex-1 bg-transparent text-sm font-mono text-text-primary focus:outline-none"
            />
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Quick Open"
            className="p-1 text-text-muted hover:text-text-primary cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {mode !== 'line' && (
          <div className="max-h-72 overflow-y-auto divide-y divide-app-border">
            {mode === 'file' &&
              (filteredFiles.length === 0 ? (
                <div className="p-4 text-xs text-text-muted">No matching files.</div>
              ) : (
                filteredFiles.map((filePath) => (
                  <button
                    key={filePath}
                    type="button"
                    onClick={() => {
                      onSelectFile(filePath);
                      onClose();
                    }}
                    className="w-full px-4 py-2.5 flex items-center gap-2.5 hover:bg-[#2a406c] text-left text-xs font-mono text-text-secondary hover:text-white cursor-pointer"
                  >
                    <FileCode2 className="w-3.5 h-3.5 text-[#598cf2] shrink-0" />
                    <span className="truncate">{filePath}</span>
                  </button>
                ))
              ))}

            {mode === 'symbol' &&
              (symbols.length === 0 ? (
                <div className="p-4 text-xs text-text-muted">
                  No indexed symbols found. Click Re-index in Explorer first.
                </div>
              ) : (
                symbols.map((sym) => (
                  <button
                    key={sym.id}
                    type="button"
                    onClick={() => {
                      onSelectFile(sym.relativePath, sym.startLine);
                      onClose();
                    }}
                    className="w-full px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-[#2a406c] text-left text-xs text-text-secondary hover:text-white cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-text-primary truncate">{sym.symbolName}</p>
                      <p className="text-[11px] text-text-muted truncate">
                        {sym.relativePath}:{sym.startLine}
                      </p>
                    </div>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-app-editor text-[#598cf2] border border-app-border shrink-0">
                      {sym.kind}
                    </span>
                  </button>
                ))
              ))}
          </div>
        )}
      </div>
    </div>
  );
};
