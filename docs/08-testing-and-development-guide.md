# 8. Testing Strategy, Design System & Roadmap

## Testing Architecture

Bankai validates both Rust backend correctness and React frontend flows without brittle manual mocks:

### 1. Frontend & Protocol Suite (`Vitest 5.1.2` + `jsdom 26.0.0`)

Located under [`src/test/`](../src/test/):
- **Real Local Loopback HTTP Testing**: `ai-providers.test.ts`, `ai-chat.test.ts`, `oauth.test.ts`, `httpAdapter.test.ts`, `git-providers.test.ts`, `SettingsPage.test.tsx`, and `AiPartnerPanel.test.tsx` spin up real ephemeral Node `http` servers (`127.0.0.1:0`) to exercise actual JSON/SSE parsing, error handling, timeouts, and multi-hop coordinator tool loops.
- **Orchestrator & Voice Unit Suites**:
  - `ai-orchestrator.test.ts`: Validates `<bankai_action>` & `<bankai_tool>` parsing, path traversal checks, line-clamping, bounded `MAX_TOOL_HOPS = 4` safety stop, and `SubagentJobInbox` + Ollama single-GPU preemption.
  - `audioPipeline.test.ts` & `neuralVoicePack.test.tsx`: Validates Web Audio RMS levels, `deviceId` / `setSinkId` routing, `sanitizeSpeechText` tag stripping, chunk boundaries, barge-in queue cancellation, Push-to-Talk shortcuts, and neural pack UI states.
- **IDE Shell & Onboarding Suites**: `ShellComponents.test.tsx`, `WelcomeWizard.test.tsx`, `Step2GitAccount.test.tsx`, `Step3AiProvider.test.tsx`, `ProjectLauncher.test.tsx`, `Workspace.test.tsx`.

### 2. Rust Backend Suite (`cargo test --lib`)

Covers SQLite migrations and foreign-key cascades (`db.rs`), AES-256-GCM encryption/decryption round-trips (`vault.rs`), multi-language symbol extraction and reference graph queries (`indexer.rs`), project profile detection (`projects.rs`), HTTP proxy cookie injection (`http_proxy.rs`), voice asset manifest integrity checks (`voice_models.rs`), and PCM16 RMS normalization (`voice_audio.rs`).

---

## Design System & Theme Tokens (`theme.css`)

[`src/styles/theme.css`](../src/styles/theme.css) defines paired Dark (`:root`) and Light (`:root[data-theme="light"]`) CSS custom properties consumed by Tailwind utility classes (`tailwind.config.js`):

- Surfaces: `--bg-app-rgb`, `--bg-surface-rgb`, `--bg-sidebar-rgb`, `--bg-surface-elevated-rgb`, `--bg-editor-rgb`
- Highlights & Focus: `--bg-highlight-rgb` (`64 102 179` dark / `191 219 254` light), `--border-subtle-rgb`, `--border-focus-rgb`
- Typography & High-Contrast Alerts: `--text-primary-rgb`, `--text-secondary-rgb`, `--text-muted-rgb`, `--alert-error-bg`, `--alert-error-border`, `--alert-error-text` (`#fecdd3` dark / `#000000` light so error banners and selects stay readable across themes)

---

## Implemented Architecture Summary

All core roadmap subsystems are implemented across the Rust backend and React frontend:

- 4-step Onboarding Wizard (`WelcomeWizard`), GitHub / GitLab / Forgejo auth + `http_proxy.rs`, and SQLite Project Launcher (`ProjectLauncher` with project-grouped activity summaries)
- Tauri 2 + React 18 multi-pane IDE Workspace (`CodeEditor`, `#4066b3` synchronized highlights, Quick Open, collapsible/full-range splitters with SQLite pixel dimension persistence via `004_layout_dimensions.sql`)
- Multi-language symbol & call-graph indexer (`indexer.rs`) and `portable-pty` embedded terminals (`TerminalPanel` + editor terminal tabs)
- Encrypted Secrets Vault (`bankai.vault`) & 5 live LLM providers (`Anthropic`, `OpenAI`, `Gemini`, `Ollama`, `Custom`)
- Bounded 4-hop AI Coordinator tool loop (`toolRegistry.ts`), asynchronous background `SubagentJobInbox`, Stop cancellation, and Collapsible Background Agents tray
- Continuous Voice Partner + Push-to-Talk + Native **Piper TTS** & **Whisper tiny.en** voice pack manager (`voice_models.rs`, `voice_audio.rs` with cross-OS fallback guards)
- Complete 6-tab Settings panel (LLM Providers, Accounts, Voice Partner, Appearance, Keybindings, Privacy & Data)
- Policy Rule Validator & Tool Firewall (`policy.rs`, `policyEngine.ts`), interactive `PolicyEditorModal`, dynamic soft contributor leveling in `StatusBar`, and **Policy-Enforced Commit Review Modal** (`CommitReviewModal.tsx` + `projects.rs`)
- Integrated **Testing Sidebar Suite Runner** & parsed **Test Results Modal** (`testing.rs`, `TestResultsModal.tsx`) backed by SQLite `test_runs`
- **External MCP Host Bridge** (`mcp.rs`, `005_mcp_servers.sql`, Extensions sidebar manager) gated behind the Policy Firewall
