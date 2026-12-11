import type { LlmChatMessage } from '@/features/ai-providers';
import type {
  ChatContextItem,
  ContributionProfileRecord,
  IndexedSymbolRecord,
  McpToolInfo,
  PartnerMode,
  ProjectRecord,
  SymbolEdgeRecord,
} from '@/features/backend/types';
import type { OpenEditorTab } from '@/features/workspace/types';

export interface SubagentInboxContextItem {
  id: string;
  role: string;
  task: string;
  findings: string;
}

export interface GroundedPromptInput {
  project: ProjectRecord;
  profile: ContributionProfileRecord | null;
  mode: PartnerMode;
  userPrompt: string;
  history: Array<{ role: 'user' | 'partner'; content: string }>;
  activeFile: OpenEditorTab | null;
  attachedContexts: Array<ChatContextItem & { snippet?: string }>;
  relevantSymbols: IndexedSymbolRecord[];
  symbolCallers: SymbolEdgeRecord[];
  subagentInboxResults?: SubagentInboxContextItem[];
  mcpTools?: McpToolInfo[];
}

function getPersonaInstructions(mode: PartnerMode): string {
  switch (mode) {
    case 'critical':
      return 'You are in CRITICAL PARTNER mode: challenge assumptions, check concurrency, integer bounds, null/empty contracts, edge cases, and policy compliance rigorously.';
    case 'peer':
      return 'You are in PEER PARTNER mode: collaborate concisely on architecture, data flow, and design trade-offs.';
    case 'teach':
    default:
      return 'You are in TEACH PARTNER mode: explain unfamiliar code step-by-step, trace callers, and point out defensive invariants clearly.';
  }
}

export function formatNumberedLines(content: string, startLine: number = 1, maxLines: number = 140): string {
  const all = content.split('\n');
  const slice = all.slice(Math.max(0, startLine - 1), Math.max(0, startLine - 1) + maxLines);
  return slice
    .map((line, idx) => `${startLine + idx}: ${line}`)
    .join('\n');
}

export function buildGroundedPartnerMessages(input: GroundedPromptInput): LlmChatMessage[] {
  const policyLines = [
    'INVIOLABLE HUMAN AUTHORSHIP INVARIANT:',
    '- You NEVER draft commit messages, PR descriptions, changelog entries, or public code review comments on behalf of the contributor.',
    '- If asked to write public contribution text, decline politely and instead explain what technical facts and trade-offs the contributor should summarize in their own words.',
  ];
  if (input.profile?.policyTier === 'strict') {
    policyLines.push(
      `- This repository enforces STRICT AI Policy (detected from ${input.profile.sourcePath || 'repository rules'}). Explain and navigate code strictly for human learning.`
    );
  }

  const actionSchema = [
    'REAL-TIME EDITOR SYNCHRONIZATION & TOOL CALLS:',
    'When referencing specific functions or line ranges present in the provided files or symbol index, emit one or more action tags so the IDE opens, scrolls, and highlights those exact lines in real time:',
    '<bankai_action>{"type":"highlight_range","path":"relative/path.ext","startLine":10,"endLine":18,"reason":"short note"}</bankai_action>',
    '<bankai_action>{"type":"scroll_to_line","path":"relative/path.ext","line":10}</bankai_action>',
    'READ-ONLY CODEBASE TOOLS (bounded coordinator turn; max 4 hops; invoke only when needed context is missing):',
    '<bankai_tool>{"tool":"read_file","args":{"path":"relative/path.ext","startLine":1,"endLine":120}}</bankai_tool>',
    '<bankai_tool>{"tool":"search_code","args":{"query":"symbolOrText","maxResults":15}}</bankai_tool>',
    '<bankai_tool>{"tool":"query_symbols","args":{"query":"SymbolName"}}</bankai_tool>',
    '<bankai_tool>{"tool":"get_symbol_references","args":{"symbolName":"SymbolName"}}</bankai_tool>',
    '<bankai_tool>{"tool":"git_status","args":{}}</bankai_tool>',
    '<bankai_tool>{"tool":"git_diff","args":{"path":"relative/path.ext"}}</bankai_tool>',
    '<bankai_tool>{"tool":"dispatch_subagent","args":{"role":"explorer","task":"scoped read-only check","targetPath":"relative/path.ext"}}</bankai_tool>',
    'Only cite file paths and line numbers present in the supplied codebase context or tool outputs.',
  ];

  if (input.mcpTools && input.mcpTools.length > 0) {
    const mcpLines = input.mcpTools.slice(0, 15).map(
      (t) => `- server="${t.serverName}" name="${t.name}": ${t.description || 'External MCP tool'}`
    );
    actionSchema.push(
      'EXTERNAL MCP BRIDGE TOOLS (subject to Policy Firewall):',
      '<bankai_tool>{"tool":"mcp_call","args":{"server":"serverName","name":"toolName","arguments":{}}}</bankai_tool>',
      ...mcpLines
    );
  }

  const contextSections: string[] = [
    `Repository: ${input.project.name} (branch: ${input.project.activeBranch || 'local'})`,
  ];

  if (input.subagentInboxResults && input.subagentInboxResults.length > 0) {
    const inboxLines = input.subagentInboxResults.map(
      (item) =>
        `<subagent_result id="${item.id}" role="${item.role}" task="${item.task}">\n${item.findings}\n</subagent_result>`
    );
    contextSections.push(
      `BACKGROUND SUBAGENT INBOX RESULTS (acknowledge if relevant):\n${inboxLines.join('\n\n')}`
    );
  }

  if (input.relevantSymbols.length > 0) {
    const symList = input.relevantSymbols
      .slice(0, 20)
      .map(
        (s) =>
          `- ${s.symbolName} [${s.kind}] in ${s.relativePath}:${s.startLine}-${s.endLine}`
      )
      .join('\n');
    contextSections.push(`INDEXED SYMBOLS:\n${symList}`);
  }

  if (input.symbolCallers.length > 0) {
    const edgeList = input.symbolCallers
      .slice(0, 15)
      .map(
        (e) =>
          `- ${e.targetSymbolName} (${e.edgeKind}) referenced at ${e.relativePath}:${e.lineNumber}`
      )
      .join('\n');
    contextSections.push(`CALL SITES / REFERENCES:\n${edgeList}`);
  }

  if (input.activeFile) {
    contextSections.push(
      `ACTIVE FILE (${input.activeFile.relativePath}):\n${formatNumberedLines(input.activeFile.content, 1, 140)}`
    );
  }

  for (const ctx of input.attachedContexts) {
    contextSections.push(
      `ATTACHED CONTEXT [${ctx.contextKind}] ${ctx.label}${ctx.snippet ? `:\n${ctx.snippet}` : ''}`
    );
  }

  const systemPrompt = [
    'You are Bankai AI Partner, a technical open-source contributor guide.',
    getPersonaInstructions(input.mode),
    policyLines.join('\n'),
    actionSchema.join('\n'),
    contextSections.join('\n\n'),
  ].join('\n\n');

  const messages: LlmChatMessage[] = [{ role: 'system', content: systemPrompt }];

  for (const turn of input.history.slice(-10)) {
    messages.push({
      role: turn.role === 'partner' ? 'assistant' : 'user',
      content: turn.content,
    });
  }

  messages.push({
    role: 'user',
    content: input.userPrompt,
  });

  return messages;
}
