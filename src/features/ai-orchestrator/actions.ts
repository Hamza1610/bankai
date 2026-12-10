export type WorkspaceAction =
  | { type: 'open_file'; path: string }
  | { type: 'scroll_to_line'; path: string; line: number }
  | {
      type: 'highlight_range';
      path: string;
      startLine: number;
      endLine: number;
      reason?: string;
    };

export interface ParsedAssistantResponse {
  displayText: string;
  actions: WorkspaceAction[];
}

const ACTION_TAG_REGEX = /<bankai_action>\s*([\s\S]*?)\s*<\/bankai_action>/gi;

/** Hides a bankai_action tag that has not closed yet, so streamed text stays readable. */
export function hideIncompleteActionMarkup(raw: string): string {
  const lower = raw.toLowerCase();
  const open = lower.lastIndexOf('<bankai_action');
  if (open < 0) return raw;
  const close = lower.indexOf('</bankai_action>', open);
  if (close >= 0) return raw;
  return raw.slice(0, open);
}
const INLINE_CITATION_REGEX =
  /\b([A-Za-z0-9_./-]+\.[A-Za-z0-9]+):(\d+)(?:[-–](\d+))?\b/g;

function normalizePositiveInt(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const rounded = Math.floor(value);
  return rounded >= 1 ? rounded : null;
}

export function parseWorkspaceActions(rawContent: string): ParsedAssistantResponse {
  const actions: WorkspaceAction[] = [];

  const cleaned = rawContent.replace(ACTION_TAG_REGEX, (_full, jsonPayload: string) => {
    try {
      const parsed = JSON.parse(jsonPayload.trim());
      if (!parsed || typeof parsed.path !== 'string' || !parsed.path.trim()) {
        return '';
      }
      const path = parsed.path.trim();

      if (parsed.type === 'open_file') {
        actions.push({ type: 'open_file', path });
      } else if (parsed.type === 'scroll_to_line') {
        const line = normalizePositiveInt(parsed.line);
        if (line !== null) {
          actions.push({ type: 'scroll_to_line', path, line });
        }
      } else if (parsed.type === 'highlight_range') {
        const startLine = normalizePositiveInt(parsed.startLine);
        const endLine = normalizePositiveInt(parsed.endLine ?? parsed.startLine);
        if (startLine !== null && endLine !== null && endLine >= startLine) {
          actions.push({
            type: 'highlight_range',
            path,
            startLine,
            endLine,
            reason: typeof parsed.reason === 'string' ? parsed.reason : undefined,
          });
        }
      }
    } catch {
      // Ignore malformed action directive without breaking displayed text
    }
    return '';
  });

  // Also capture inline file:line-end citations if not already represented by an explicit action
  let match: RegExpExecArray | null;
  const citationRegex = new RegExp(INLINE_CITATION_REGEX.source, 'g');
  while ((match = citationRegex.exec(cleaned)) !== null) {
    const path = match[1];
    const startLine = parseInt(match[2], 10);
    const endLine = match[3] ? parseInt(match[3], 10) : startLine;
    if (startLine >= 1 && endLine >= startLine) {
      const alreadyPresent = actions.some(
        (a) =>
          a.path === path &&
          a.type === 'highlight_range' &&
          a.startLine === startLine &&
          a.endLine === endLine
      );
      if (!alreadyPresent) {
        actions.push({
          type: 'highlight_range',
          path,
          startLine,
          endLine,
        });
      }
    }
  }

  return {
    displayText: cleaned.replace(/\n{3,}/g, '\n\n').trim(),
    actions,
  };
}

export function resolveWorkspaceActionPath(
  candidatePath: string,
  knownFiles: string[]
): string | null {
  const normalized = candidatePath.trim().replace(/\\/g, '/').replace(/^\.\//, '');
  if (!normalized) return null;

  if (knownFiles.includes(normalized)) {
    return normalized;
  }

  // Unique basename or suffix fallback (e.g., "validation.cpp" -> "src/validation.cpp")
  const suffixMatches = knownFiles.filter(
    (f) => f === normalized || f.endsWith(`/${normalized}`)
  );
  if (suffixMatches.length === 1) {
    return suffixMatches[0];
  }

  return null;
}

export function validateWorkspaceAction(
  action: WorkspaceAction,
  knownFiles: string[],
  maxLinesByPath: Record<string, number>
): WorkspaceAction | null {
  const resolvedPath = resolveWorkspaceActionPath(action.path, knownFiles);
  if (!resolvedPath) {
    return null;
  }

  const maxLines = maxLinesByPath[resolvedPath];
  const clampLine = (line: number): number => {
    const safe = Math.max(1, line);
    return typeof maxLines === 'number' && maxLines >= 1 ? Math.min(safe, maxLines) : safe;
  };

  if (action.type === 'open_file') {
    return { type: 'open_file', path: resolvedPath };
  }

  if (action.type === 'scroll_to_line') {
    return {
      type: 'scroll_to_line',
      path: resolvedPath,
      line: clampLine(action.line),
    };
  }

  const start = clampLine(action.startLine);
  const end = Math.max(start, clampLine(action.endLine));
  return {
    type: 'highlight_range',
    path: resolvedPath,
    startLine: start,
    endLine: end,
    reason: action.reason,
  };
}
