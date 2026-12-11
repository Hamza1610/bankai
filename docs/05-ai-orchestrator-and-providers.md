# 5. AI Partner Orchestrator & Multi-Provider LLM

Bankai's AI Partner pairs a unified **cross-provider streaming client** (`src/features/ai-providers/`) with a **bounded read-only tool loop** (`toolRegistry.ts`) and an **asynchronous background subagent inbox** (`jobInbox.ts`).

---

## Multi-Provider LLM Connectors

All 5 supported providers implement `ILlmProviderClient` (`src/features/ai-providers/types.ts`) and share [`chatStream.ts`](../src/features/ai-providers/chatStream.ts) so requests work identically in the native Tauri desktop app (via `proxy_http_stream`) and in browser/Vitest tests:

| Provider | Client | Default Endpoint | Transport & Highlights |
| :--- | :--- | :--- | :--- |
| **Anthropic** | `anthropic.ts` | `https://api.anthropic.com/v1` | Messages API (`/messages`) with SSE delta streaming |
| **OpenAI** | `openai.ts` | `https://api.openai.com/v1` | Chat Completions (`/chat/completions`) with model filtering |
| **Google Gemini** | `gemini.ts` | `https://generativelanguage.googleapis.com/v1beta` | `:generateContent` / `:streamGenerateContent?alt=sse`, `systemInstruction`, normalized `models/` IDs |
| **Ollama (Local)** | `ollama.ts` | `http://localhost:11434` | Local `/api/tags` discovery + streaming chat; enables cooperative single-GPU preemption |
| **Custom** | `custom.ts` | User-specified HTTP/HTTPS URL | Connects to any OpenAI-compatible inference server (vLLM, LM Studio, DeepSeek, etc.) |

---

## Grounded Prompt Architecture & Editor Actions

[`promptBuilder.ts`](../src/features/ai-orchestrator/promptBuilder.ts) builds every conversation turn dynamically from live IDE state:

1. **System Role & Persona Instructions**: `teach`, `critical`, or `peer`.
2. **Contribution Policy Guardrails**: Injects `strict` / `standard` / `permissive` constraints plus `INVIOLABLE HUMAN AUTHORSHIP INVARIANT`.
3. **Real-Time Synchronization Tags (`actions.ts`)**: Instructs the model to emit `<bankai_action>` tags (`open_file`, `scroll_to_line`, `highlight_range`) or clickable `path:line` references. During token streaming, `hideIncompleteActionMarkup` masks partial tags, `parseWorkspaceActions` extracts completed actions, and `validateWorkspaceAction` verifies every path against indexed files and clamps line numbers to real file bounds before highlighting `#4066b3` in `CodeEditor.tsx`.
4. **Live Context Slots**: Relevant indexed symbols (`queryIndexedSymbols`), call-site edges (`getSymbolReferences`), up to 140 numbered lines of `activeFile`, user-attached `+ Add file` chips (workspace files, external reference files, selections, diffs, or symbols), and unacknowledged `<subagent_result>` summaries.

---

## Bounded Coordinator Loop (`toolRegistry.ts`)

Rather than locking providers into incompatible native function-calling schemas, Bankai uses a unified cross-provider XML directive `<bankai_tool>{"tool":"...","args":{...}}</bankai_tool>` over `streamChat` inside `runBoundedCoordinatorTurn`:

```mermaid
sequenceDiagram
  participant User as Contributor
  participant Panel as AiPartnerPanel
  participant Coord as Coordinator (toolRegistry.ts)
  participant LLM as LLM Provider (streamChat)
  participant Repo as Read-Only Repo / Index
  participant Inbox as SubagentJobInbox

  User->>Panel: Ask question (text or voice)
  Panel->>Inbox: Check getPendingResults() -> inject <subagent_result>
  loop Up to MAX_TOOL_HOPS = 4
    Coord->>LLM: streamChat(messages)
    LLM-->>Panel: Partial text (maskStreamingDirectives) + <bankai_action>
    alt Contains <bankai_tool> directives (max 3/hop)
      Coord->>Repo: executeCoordinatorTool (read_file / search_code / query_symbols / refs / git)
      opt dispatch_subagent
        Coord->>Inbox: enqueue(explorer | reviewer | symbol-tracer)
      end
      Coord->>LLM: Append <bankai_tool_result> and continue
    else Final answer
      Panel->>Inbox: markAcknowledged(pendingIds)
      Panel-->>User: Display answer + Queue TTS
    end
  end
```

### Supported Coordinator Tools

- `read_file`: Resolves path safely against `knownFiles`, prefers unsaved open tab buffers if open, otherwise reads up to 120 lines via `readWorkspaceFile`.
- `search_code`: Searches repository text via `searchWorkspaceText` (capped at 25 hits).
- `query_symbols` / `get_symbol_references`: Queries the SQLite symbol index and call-site graph.
- `git_status` / `git_diff`: Inspects working tree changes and unified file diffs (`gitFileDiff`, capped at 4000 chars).
- `dispatch_subagent`: Spawns an asynchronous read-only background job without blocking the interactive Coordinator response or voice conversation.
- `mcp_call`: Invokes an external `stdio` or `http` MCP tool via `mcp.rs`, gated strictly behind [`evaluateToolPermission`](../src/features/policy/policyEngine.ts) (blocked under `strict` tier and configurable per-tool in `PolicyEditorModal.tsx`).

---

## Non-Blocking Background Subagent Inbox (`jobInbox.ts`)

`SubagentJobInbox` decouples deeper repository exploration from live conversation:

- **Workers & Roles**: `explorer`, `reviewer`, and `symbol-tracer`. Each job executes scoped read-only tool checks and optional concise summarization (`maxTokens: 512`).
- **Cancellation & Lifecycle**: Each job runs with its own `AbortController`; users can cancel individual jobs (`cancelJob`), dismiss completed items (`dismissJob`), or abort the active Coordinator stream via the **Stop** button (`handleStopGeneration`), and unmounting or switching projects cleans up via `cancelAll()`.
- **Ollama Single-GPU Preemption**: When the active provider is `ollama` (`singleGpuPreempt: true`), `setCoordinatorBusy(true, true)` holds queued background workers until the foreground Coordinator turn completes so local GPU inference never stalls or thrashes VRAM.
- **Inbox Integration**: Completed unacknowledged findings remain visible in the collapsible **Background Agents** tray and are injected cleanly as `<subagent_result>` XML blocks on the next Coordinator turn (`markAcknowledged`).
