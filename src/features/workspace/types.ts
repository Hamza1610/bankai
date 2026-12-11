export interface OpenEditorTab {
  relativePath: string;
  fileName: string;
  content: string;
  savedContent: string;
  isDirty: boolean;
  cursorLine: number;
  kind?: 'file' | 'terminal';
}

export interface HighlightRange {
  relativePath: string;
  startLine: number;
  endLine: number;
  reason?: string;
}

export interface OutputLogEntry {
  id: string;
  timestamp: string;
  source: 'Indexer' | 'Git' | 'Editor' | 'Terminal' | 'Policy' | 'Testing' | 'MCP';
  message: string;
  level: 'info' | 'success' | 'warn' | 'error';
}

export interface WorkspaceProblem {
  id: string;
  severity: 'warning' | 'error' | 'info';
  source: string;
  message: string;
  relativePath?: string;
  line?: number;
}
