# 1. Overview, Philosophy & Onboarding

## Why Bankai Exists

Contributing to unfamiliar open-source repositories (for example, large C++, Rust, or TypeScript codebases) carries two major bottlenecks:

1. **Orientation cost**: Finding entry points, tracing cross-file call sites, and understanding project conventions takes hours before writing a single line of code.
2. **AI policy conflicts**: Many open-source maintainers prohibit or restrict unattributed LLM-generated commits and pull request descriptions. Conventional AI coding assistants optimize for generating full patches, tempting contributors to paste code they do not fully understand.

Bankai resolves both bottlenecks by separating **exploration & reasoning** from **authorship**: the AI acts as a grounded codebase navigator, voice-capable explainer, and critical reviewer while the contributor reads the exact referenced lines and writes every change themselves.

---

## Core Design Invariants

### 1. Inviolable Human Authorship Invariant

Implemented directly in [`src/features/ai-orchestrator/promptBuilder.ts`](../src/features/ai-orchestrator/promptBuilder.ts), every Coordinator system prompt injects non-overridable guardrails:

- Under `strict` and `standard` repository profiles, Bankai instructs the AI **not to write, fabricate, or paste complete commit messages or PR descriptions** and keeps code generation focused on small conceptual hints rather than drop-in patch dumps.
- The Coordinator toolset in [`src/features/ai-orchestrator/toolRegistry.ts`](../src/features/ai-orchestrator/toolRegistry.ts) is strictly **read-only** (`read_file`, `search_code`, `query_symbols`, `get_symbol_references`, `git_status`, `git_diff`, `dispatch_subagent`) — there is no filesystem-write or `git commit` tool exposed to the AI.

### 2. Three AI Partner Modes

Users switch seamlessly between three reasoning personas inside [`AiPartnerPanel.tsx`](../src/components/workspace/AiPartnerPanel.tsx) (persisted per project via `app_preferences.partner_default_mode` and per `chat_sessions.mode`):

| Mode | Behavior | Ideal When |
| :--- | :--- | :--- |
| `teach` | Patient conceptual mentor that explains architecture, data flow, and edge cases step by step while highlighting symbols in the editor | Learning an unfamiliar subsystem |
| `critical` | Skeptical senior maintainer that probes invariants, failure modes, race conditions, and security/performance assumptions | Self-reviewing a design or diff before opening a PR |
| `peer` | Concise engineering peer focused on direct cross-file traces, call sites, and terse pointers | Fast navigation when you already know the codebase |

### 3. Contribution Profiles (`strict`, `standard`, `permissive`)

When opening or cloning a project, `projects.rs` inspects repository files (including `CONTRIBUTING.md` and `.bankai/profile.json`) to create a `contribution_profiles` row storing:
- `policy_tier`: `'strict' | 'standard' | 'permissive'`
- `allow_ai_commit_text`: Boolean flag (`0 | 1`)
- `allow_ai_pr_text`: Boolean flag (`0 | 1`)
- `source_path` and `rules_json`

---

## 4-Step Onboarding Flow & Project Launcher

```mermaid
flowchart LR
  S1["Step 1: Welcome<br/>(Step1Welcome.tsx)"] --> S2["Step 2: Git Account<br/>(Step2GitAccount.tsx)"]
  S2 --> S3["Step 3: AI Provider<br/>(Step3AiProvider.tsx)"]
  S3 --> S4["Step 4: Ready<br/>(Step4WorkspaceReady.tsx)"]
  S4 --> LAUNCH["Project Launcher<br/>(ProjectLauncher.tsx)"]
  LAUNCH -->|Clone Repository| CLONE["CloneRepositoryModal.tsx"]
  LAUNCH -->|Local Directory| PICK["FolderPickerModal.tsx"]
  CLONE --> WS["Main IDE Workspace<br/>(Workspace.tsx)"]
  PICK --> WS
```

- **Step 1 (`Step1Welcome.tsx`)**: Introduces Bankai's human-first philosophy and switches between Dark and Light theme tokens live.
- **Step 2 (`Step2GitAccount.tsx`)**: Connects GitHub, GitLab, or self-hosted Forgejo/Gitea instances using Personal Access Tokens (`AccessTokenModal.tsx`) or PKCE OAuth (`oauth.ts`), plus scope transparency (`ReviewAccessModal.tsx`).
- **Step 3 (`Step3AiProvider.tsx`)**: Configures and live-verifies Anthropic, OpenAI, Google Gemini, local Ollama, or any Custom OpenAI-compatible endpoint (`models` list + role assignment + voice support flag).
- **Step 4 (`Step4WorkspaceReady.tsx`)**: Confirms readiness and hands off to `ProjectLauncher.tsx`, which displays recent repositories, 1-click connected-account or URL clone/open modals, and a project-grouped timestamped activity feed (`relativeTime.ts`).
