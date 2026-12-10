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

## Roadmap Status Summary

### Implemented Capabilities

- 4-step Onboarding Wizard (`WelcomeWizard`), GitHub / GitLab / Forgejo auth + `http_proxy.rs`, and SQLite Project Launcher (`ProjectLauncher`)
- Tauri 2 + React 18 multi-pane IDE Workspace (`CodeEditor`, `#4066b3` synchronized highlights, Quick Open, Source Control diff preview, collapsible/full-range splitters)
- Multi-language symbol & call-graph indexer (`indexer.rs`) and `portable-pty` embedded terminals (`TerminalPanel` + editor terminal tabs)
- Encrypted Secrets Vault (`bankai.vault`) & 5 live LLM providers (`Anthropic`, `OpenAI`, `Gemini`, `Ollama`, `Custom`)
- Bounded 4-hop AI Coordinator tool loop (`toolRegistry.ts`), asynchronous background `SubagentJobInbox`, Stop cancellation, and Collapsible Background Agents tray
- Continuous Voice Partner + Push-to-Talk + Native **Piper TTS** & **Whisper tiny.en** voice pack manager (`voice_models.rs`, `voice_audio.rs`)
- Complete 6-tab Settings panel (LLM Providers, Accounts, Voice Partner, Appearance, Keybindings, Privacy & Data)

### Planned Next Capabilities

- **Policy Rule Validator & Tool Firewall**: Dedicated Rust/TypeScript rule checker screening commit messages and gating Coordinator/subagent/external tool permissions per `contribution_profiles` tier, plus an interactive Policy Editor modal and dynamic contributor progression signals.
- **Policy-Enforced Commit Review Modal**: Guided staging, AI-authorship compliance screening, and human-authored commit confirmation.
- **Structured Test Runner & Results Modal**: Test case tree inside the Testing sidebar, structured pass/fail output parser, and `test_runs` summary modal.
- **SQLite Workspace Layout Sync & Release Build**: Persisting pixel panel dimensions alongside panel toggles in SQLite and desktop bundler packaging verification.
- **External MCP & Plugin Bridge**: Sandbox-gated `stdio`/HTTP MCP integration behind the permission firewall.
