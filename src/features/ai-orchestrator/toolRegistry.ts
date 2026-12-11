import type { ILlmProviderClient, LlmChatMessage, LlmChatResult } from '@/features/ai-providers';
import type {
  ContributionProfileRecord,
  GitStatusEntry,
  IndexedSymbolRecord,
  SearchMatch,
  SymbolEdgeRecord,
} from '@/features/backend/types';
import { evaluateToolPermission, parsePolicyRules } from '@/features/policy/policyEngine';
import type { OpenEditorTab } from '@/features/workspace/types';
import {
  hideIncompleteActionMarkup,
  parseWorkspaceActions,
  resolveWorkspaceActionPath,
  WorkspaceAction,
} from './actions';

export type CoordinatorToolName =
  | 'read_file'
  | 'search_code'
  | 'query_symbols'
  | 'get_symbol_references'
  | 'git_status'
  | 'git_diff'
  | 'dispatch_subagent'
  | 'mcp_call';

export interface ToolCallDirective {
  tool: CoordinatorToolName;
  args: Record<string, unknown>;
}

export interface ToolExecutionRecord {
  tool: CoordinatorToolName;
  summary: string;
  ok: boolean;
  durationMs: number;
}

export interface ToolRuntimeContext {
  projectId: string;
  projectRoot: string;
  profile?: ContributionProfileRecord | null;
  knownFiles: string[];
  openTabs: OpenEditorTab[];
  readWorkspaceFile?: (projectRoot: string, relativePath: string) => Promise<string>;
  searchWorkspaceText?: (projectRoot: string, query: string, maxResults?: number) => Promise<SearchMatch[]>;
  queryIndexedSymbols: (projectId: string, query: string) => Promise<IndexedSymbolRecord[]>;
  getSymbolReferences: (projectId: string, symbolName: string) => Promise<SymbolEdgeRecord[]>;
  gitWorkspaceStatus?: (projectRoot: string) => Promise<GitStatusEntry[]>;
  gitFileDiff: (projectRoot: string, relativePath: string) => Promise<string>;
  onDispatchSubagent?: (role: 'explorer' | 'reviewer' | 'symbol-tracer', task: string, targetPath?: string) => string;
  callMcpTool?: (serverName: string, toolName: string, argumentsJson: string) => Promise<string>;
}

export const MAX_TOOL_HOPS = 4;
const MAX_READ_LINES = 120;
const MAX_DIFF_CHARS = 4000;

const SUPPORTED_TOOLS = new Set<CoordinatorToolName>([
  'read_file',
  'search_code',
  'query_symbols',
  'get_symbol_references',
  'git_status',
  'git_diff',
  'dispatch_subagent',
  'mcp_call',
]);

const TOOL_TAG_REGEX = /<bankai_tool>\s*([\s\S]*?)\s*<\/bankai_tool>/gi;

/** Hides an unclosed <bankai_tool> directive while a token stream is in flight. */
export function hideIncompleteToolMarkup(raw: string): string {
  const lower = raw.toLowerCase();
  const open = lower.lastIndexOf('<bankai_tool');
  if (open < 0) return raw;
  const close = lower.indexOf('</bankai_tool>', open);
  if (close >= 0) return raw;
  return raw.slice(0, open);
}

export function maskStreamingDirectives(raw: string): string {
  return hideIncompleteActionMarkup(hideIncompleteToolMarkup(raw));
}

export function stripCompletedToolTags(raw: string): string {
  return raw.replace(TOOL_TAG_REGEX, '').replace(/\n{3,}/g, '\n\n').trim();
}

export function parseToolCalls(rawContent: string): {
  displayText: string;
  calls: ToolCallDirective[];
} {
  const calls: ToolCallDirective[] = [];
  const stripped = rawContent.replace(TOOL_TAG_REGEX, (_full, jsonPayload: string) => {
    try {
      const parsed = JSON.parse(jsonPayload.trim()) as Record<string, unknown>;
      const rawTool = typeof parsed.tool === 'string' ? parsed.tool.trim() : '';
      if (SUPPORTED_TOOLS.has(rawTool as CoordinatorToolName)) {
        const args =
          parsed.args && typeof parsed.args === 'object' && !Array.isArray(parsed.args)
            ? (parsed.args as Record<string, unknown>)
            : { ...parsed };
        delete args.tool;
        calls.push({ tool: rawTool as CoordinatorToolName, args });
      }
    } catch {
      // Ignore malformed tool payload cleanly
    }
    return '';
  });

  return {
    displayText: stripped.replace(/\n{3,}/g, '\n\n').trim(),
    calls,
  };
}

function clampLineInt(val: unknown, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(1, Math.floor(val));
}

function formatSlice(content: string, startLine: number, endLine: number): string {
  const lines = content.split('\n');
  const clampedStart = Math.min(Math.max(1, startLine), Math.max(1, lines.length));
  const clampedEnd = Math.min(
    Math.max(clampedStart, endLine),
    clampedStart + MAX_READ_LINES - 1,
    lines.length
  );
  const numbered = lines
    .slice(clampedStart - 1, clampedEnd)
    .map((line, i) => `${clampedStart + i}: ${line}`)
    .join('\n');
  return `[Lines ${clampedStart}-${clampedEnd} of ${lines.length}]\n${numbered}`;
}

export async function executeCoordinatorTool(
  directive: ToolCallDirective,
  ctx: ToolRuntimeContext,
  signal?: AbortSignal
): Promise<{ output: string; ok: boolean; summary: string }> {
  if (signal?.aborted) {
    throw new DOMException('Tool execution aborted.', 'AbortError');
  }

  const firewallToolKey =
    directive.tool === 'mcp_call'
      ? `mcp:${typeof directive.args.server === 'string' ? directive.args.server.trim() : 'unknown'}:${typeof directive.args.name === 'string' ? directive.args.name.trim() : 'unknown'}`
      : directive.tool;

  const perm = evaluateToolPermission(firewallToolKey, directive.args, ctx.profile);
  if (!perm.allowed) {
    return {
      ok: false,
      summary: `${firewallToolKey} blocked by policy`,
      output: perm.reason || 'Tool blocked by active contribution policy firewall.',
    };
  }

  switch (directive.tool) {
    case 'read_file': {
      const rawPath = typeof directive.args.path === 'string' ? directive.args.path : '';
      const resolved = resolveWorkspaceActionPath(rawPath, ctx.knownFiles);
      if (!resolved) {
        return {
          ok: false,
          summary: `read_file(${rawPath}) rejected`,
          output: `Path "${rawPath}" was not found in repository index.`,
        };
      }

      const startLine = clampLineInt(directive.args.startLine, 1);
      const endLine = clampLineInt(directive.args.endLine, startLine + MAX_READ_LINES - 1);
      const openTab = ctx.openTabs.find((t) => t.relativePath === resolved);
      if (openTab) {
        return {
          ok: true,
          summary: `Read ${resolved}:${startLine}-${endLine}`,
          output: formatSlice(openTab.content, startLine, endLine),
        };
      }
      if (!ctx.readWorkspaceFile) {
        return {
          ok: false,
          summary: `read_file(${resolved}) unavailable`,
          output: 'Workspace file reader is unavailable in this runtime.',
        };
      }
      try {
        const content = await ctx.readWorkspaceFile(ctx.projectRoot, resolved);
        return {
          ok: true,
          summary: `Read ${resolved}`,
          output: formatSlice(content, startLine, endLine),
        };
      } catch (err) {
        return {
          ok: false,
          summary: `read_file(${resolved}) error`,
          output: err instanceof Error ? err.message : String(err),
        };
      }
    }

    case 'search_code': {
      const query = typeof directive.args.query === 'string' ? directive.args.query.trim() : '';
      if (!query) {
        return { ok: false, summary: 'search_code (empty)', output: 'Non-empty search query required.' };
      }
      if (!ctx.searchWorkspaceText) {
        return {
          ok: false,
          summary: `search_code("${query}") unavailable`,
          output: 'Code search service is unavailable in this runtime.',
        };
      }
      const maxResults = Math.min(clampLineInt(directive.args.maxResults, 15), 25);
      const matches = await ctx.searchWorkspaceText(ctx.projectRoot, query, maxResults);
      if (matches.length === 0) {
        return {
          ok: true,
          summary: `Search "${query}" (0 hits)`,
          output: `No matches found for "${query}".`,
        };
      }
      return {
        ok: true,
        summary: `Search "${query}" (${matches.length} hits)`,
        output: matches
          .slice(0, maxResults)
          .map((m) => `${m.relativePath}:${m.lineNumber}: ${m.lineText.trim()}`)
          .join('\n'),
      };
    }

    case 'query_symbols': {
      const query = typeof directive.args.query === 'string' ? directive.args.query.trim() : '';
      const syms = await ctx.queryIndexedSymbols(ctx.projectId, query);
      if (syms.length === 0) {
        return {
          ok: true,
          summary: `Symbols "${query}" (0 found)`,
          output: `No indexed symbols matched "${query}".`,
        };
      }
      return {
        ok: true,
        summary: `Symbols "${query}" (${syms.length} found)`,
        output: syms
          .slice(0, 20)
          .map((s) => `${s.symbolName} [${s.kind}] in ${s.relativePath}:${s.startLine}-${s.endLine}`)
          .join('\n'),
      };
    }

    case 'get_symbol_references': {
      const symbolName =
        typeof directive.args.symbolName === 'string' ? directive.args.symbolName.trim() : '';
      if (!symbolName) {
        return { ok: false, summary: 'get_symbol_references (empty)', output: 'symbolName is required.' };
      }
      const refs = await ctx.getSymbolReferences(ctx.projectId, symbolName);
      if (refs.length === 0) {
        return {
          ok: true,
          summary: `Refs ${symbolName} (0 found)`,
          output: `No recorded references for symbol "${symbolName}".`,
        };
      }
      return {
        ok: true,
        summary: `Refs ${symbolName} (${refs.length} found)`,
        output: refs
          .slice(0, 20)
          .map((r) => `${r.targetSymbolName} (${r.edgeKind}) at ${r.relativePath}:${r.lineNumber}`)
          .join('\n'),
      };
    }

    case 'git_status': {
      if (!ctx.gitWorkspaceStatus) {
        return { ok: false, summary: 'git_status unavailable', output: 'Git status unavailable.' };
      }
      const entries = await ctx.gitWorkspaceStatus(ctx.projectRoot);
      if (entries.length === 0) {
        return { ok: true, summary: 'Git status (clean)', output: 'Working tree clean.' };
      }
      return {
        ok: true,
        summary: `Git status (${entries.length} changed)`,
        output: entries
          .slice(0, 40)
          .map((e) => `${e.status} ${e.relativePath}`)
          .join('\n'),
      };
    }

    case 'git_diff': {
      const rawPath = typeof directive.args.path === 'string' ? directive.args.path : '';
      const resolved = resolveWorkspaceActionPath(rawPath, ctx.knownFiles);
      if (!resolved) {
        return {
          ok: false,
          summary: `git_diff(${rawPath}) rejected`,
          output: `Path "${rawPath}" was not found in repository index.`,
        };
      }
      const diff = await ctx.gitFileDiff(ctx.projectRoot, resolved);
      if (!diff.trim()) {
        return {
          ok: true,
          summary: `Diff ${resolved} (clean)`,
          output: `No uncommitted diff for ${resolved}.`,
        };
      }
      const trimmed =
        diff.length > MAX_DIFF_CHARS ? `${diff.slice(0, MAX_DIFF_CHARS)}\n... [truncated]` : diff;
      return { ok: true, summary: `Diff ${resolved}`, output: trimmed };
    }

    case 'dispatch_subagent': {
      const rawRole = typeof directive.args.role === 'string' ? directive.args.role.trim() : '';
      const role =
        rawRole === 'reviewer' || rawRole === 'symbol-tracer' ? rawRole : 'explorer';
      const task = typeof directive.args.task === 'string' ? directive.args.task.trim() : '';
      if (!task) {
        return { ok: false, summary: 'dispatch_subagent (empty)', output: 'Subagent task description required.' };
      }
      const targetPath =
        typeof directive.args.targetPath === 'string' ? directive.args.targetPath : undefined;
      if (!ctx.onDispatchSubagent) {
        return {
          ok: false,
          summary: 'dispatch_subagent unavailable',
          output: 'Async subagent runner is unavailable.',
        };
      }
      const jobId = ctx.onDispatchSubagent(role, task, targetPath);
      return {
        ok: true,
        summary: `Queued ${role} subagent (${jobId})`,
        output: `Dispatched background ${role} job "${jobId}" for task: ${task}. Its findings will arrive in the Coordinator inbox once ready—answer the contributor concisely now without blocking.`,
      };
    }

    case 'mcp_call': {
      const serverName = typeof directive.args.server === 'string' ? directive.args.server.trim() : '';
      const toolName = typeof directive.args.name === 'string' ? directive.args.name.trim() : '';
      if (!serverName || !toolName) {
        return {
          ok: false,
          summary: 'mcp_call (invalid args)',
          output: 'MCP server and tool name are required.',
        };
      }
      if (!ctx.callMcpTool) {
        return {
          ok: false,
          summary: `mcp:${serverName}:${toolName} unavailable`,
          output: 'External MCP bridge is unavailable in this runtime.',
        };
      }
      try {
        const rawArgs = directive.args.arguments ?? {};
        const argsJson =
          typeof rawArgs === 'string' ? rawArgs : JSON.stringify(rawArgs);
        const result = await ctx.callMcpTool(serverName, toolName, argsJson);
        return {
          ok: true,
          summary: `MCP ${serverName}:${toolName}`,
          output: result.slice(0, 4000),
        };
      } catch (err) {
        return {
          ok: false,
          summary: `MCP ${serverName}:${toolName} error`,
          output: err instanceof Error ? err.message : String(err),
        };
      }
    }
  }
}

export interface RunBoundedCoordinatorOptions {
  client: ILlmProviderClient;
  apiKey: string;
  model: string;
  endpointUrl: string;
  messages: LlmChatMessage[];
  toolContext: ToolRuntimeContext;
  signal?: AbortSignal;
  onPartialDisplay?: (displayText: string, actions: WorkspaceAction[], rawAccumulated: string) => void;
  onToolStatus?: (status: string | null) => void;
}

export interface BoundedCoordinatorResult {
  success: boolean;
  content: string;
  model: string;
  toolHistory: ToolExecutionRecord[];
  error?: Extract<LlmChatResult, { success: false }>['error'];
}

export async function runBoundedCoordinatorTurn(
  options: RunBoundedCoordinatorOptions
): Promise<BoundedCoordinatorResult> {
  const workingMessages: LlmChatMessage[] = [...options.messages];
  const toolHistory: ToolExecutionRecord[] = [];
  let lastModel = options.model;
  const maxHops = parsePolicyRules(options.toolContext.profile).maxToolHops ?? MAX_TOOL_HOPS;

  for (let hop = 0; hop < maxHops; hop += 1) {
    if (options.signal?.aborted) {
      return {
        success: false,
        content: '',
        model: lastModel,
        toolHistory,
        error: { code: 'UNKNOWN', message: 'The chat request was cancelled.' },
      };
    }

    const res = await options.client.streamChat({
      apiKey: options.apiKey,
      model: options.model,
      endpointUrl: options.endpointUrl,
      messages: workingMessages,
      signal: options.signal,
      onDelta: (_delta, accumulated) => {
        if (options.signal?.aborted) return;
        const visibleRaw = maskStreamingDirectives(stripCompletedToolTags(accumulated));
        const parsed = parseWorkspaceActions(visibleRaw);
        options.onPartialDisplay?.(parsed.displayText, parsed.actions, accumulated);
      },
    });

    if (!res.success) {
      return {
        success: false,
        content: '',
        model: lastModel,
        toolHistory,
        error: res.error,
      };
    }

    lastModel = res.model || lastModel;
    const { displayText, calls } = parseToolCalls(res.content);
    if (calls.length === 0 || hop === maxHops - 1) {
      options.onToolStatus?.(null);
      return {
        success: true,
        content: stripCompletedToolTags(res.content) || displayText,
        model: lastModel,
        toolHistory,
      };
    }

    // Execute up to 3 tool directives emitted in this hop sequentially
    const boundedCalls = calls.slice(0, 3);
    const resultBlocks: string[] = [];

    for (const call of boundedCalls) {
      const t0 = Date.now();
      options.onToolStatus?.(`Running ${call.tool}...`);
      const executed = await executeCoordinatorTool(call, options.toolContext, options.signal);
      toolHistory.push({
        tool: call.tool,
        summary: executed.summary,
        ok: executed.ok,
        durationMs: Date.now() - t0,
      });
      resultBlocks.push(
        `<bankai_tool_result tool="${call.tool}" ok="${executed.ok}">\n${executed.output}\n</bankai_tool_result>`
      );
    }

    workingMessages.push({ role: 'assistant', content: res.content });
    workingMessages.push({
      role: 'user',
      content: `${resultBlocks.join('\n\n')}\n\nUse these verified tool outputs to answer the contributor directly without repeating completed tool calls.`,
    });
  }

  options.onToolStatus?.(null);
  return {
    success: false,
    content: '',
    model: lastModel,
    toolHistory,
    error: { code: 'UNKNOWN', message: 'Coordinator exceeded tool hop limit.' },
  };
}
