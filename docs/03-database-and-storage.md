# 3. Database Schema & Encrypted Vault

Bankai stores structured local state in **SQLite** (`bankai.db` inside Tauri's `app_data_dir`) managed by [`src-tauri/src/db.rs`](../src-tauri/src/db.rs), while cryptographic credentials are isolated in an **AES-256-GCM vault** ([`src-tauri/src/vault.rs`](../src-tauri/src/vault.rs)).

---

## Entity-Relationship Diagram

```mermaid
erDiagram
  projects ||--o{ activities : logs
  projects ||--o| contribution_profiles : enforces
  projects ||--o{ indexed_files : contains
  projects ||--o{ indexed_symbols : indexes
  projects ||--o{ symbol_edges : traces
  projects ||--o| workspace_layout : saves
  projects ||--o{ open_tabs : keeps
  projects ||--o{ chat_sessions : hosts
  projects ||--o{ test_runs : records

  indexed_files ||--o{ indexed_symbols : defines
  indexed_files ||--o{ symbol_edges : emits
  indexed_symbols ||--o{ symbol_edges : target

  chat_sessions ||--o{ chat_messages : contains
  chat_messages ||--o{ chat_message_contexts : attaches
```

---

## SQLite Migrations

`db.rs` enables `PRAGMA foreign_keys = ON` and SQLite Write-Ahead Logging (WAL) on connection startup, then applies sequential SQL migrations from `src-tauri/migrations/`:

### 1. [`001_initial.sql`](../src-tauri/migrations/001_initial.sql) — Core Workspace Schema

| Table | Purpose & Key Constraints |
| :--- | :--- |
| `projects` | Registered repositories (`local_path` unique, partial unique index `idx_projects_single_active` ensuring at most one `is_active = 1`, `ast_symbol_count >= 0`) |
| `activities` | Launcher timeline (`project_cloned`, `project_opened`, `indexed`, `tests_run`, `git_connected`, `ai_connected`, `commit_reviewed`) |
| `git_accounts` | GitHub / GitLab / Forgejo identities (`auth_method IN ('pat', 'oauth')`, opaque `secret_ref`, unique per `(provider, instance_url, username)`) |
| `llm_providers` | Verified AI provider configurations (`selected_model`, `explanation_model`, `voice_partner_mode`, `voice_supported`, `secret_ref`, unique per `(provider, endpoint_url)`) |
| `contribution_profiles` | Per-project policy tier (`strict`, `standard`, `permissive`), `allow_ai_commit_text`, `allow_ai_pr_text`, `source_path`, `rules_json` |
| `indexed_files` | Tracked workspace files with `language`, `line_count`, `content_hash`, and `last_modified_ms` |
| `indexed_symbols` | Extracted code symbols (`function`, `method`, `struct`, `class`, `enum`, `interface`, `module`, `const`) with `signature`, `start_line`, `end_line` |
| `symbol_edges` | Call/import/type reference graph (`edge_kind IN ('call', 'import', 'implement', 'type_ref')`, `line_number`) |
| `workspace_layout` | Sidebar tab, panel open/collapsed flags (`sidebar_open`, `ai_panel_open`, `bottom_panel_open`), `active_bottom_tab`, and `active_chat_session_id` |
| `open_tabs` | Persisted editor tabs per project (`relative_path`, `is_active`, cursor line/column, scroll top, `sort_order`) |
| `chat_sessions` | AI Partner conversation threads (`mode IN ('teach', 'critical', 'peer')`, optional `linked_file` + validated line range) |
| `chat_messages` | Individual conversation turns (`role IN ('user', 'partner')`, `model_used`, `content`, `actions_json`) |
| `chat_message_contexts` | Attached code snippets (`context_kind IN ('file', 'selection', 'symbol', 'diff', 'issue')`) |
| `test_runs` | Recorded build/test execution metrics (`suite_name`, `command`, `status`, `passed_count`, `failed_count`, `duration_ms`) |

### 2. [`002_preferences.sql`](../src-tauri/migrations/002_preferences.sql) — Singleton App Preferences

Stores the single global row (`CHECK (id = 1)`) in `app_preferences`:
- Theme (`dark` / `light`), `editor_font_size` (`10`–`28`), `interface_density` (`comfortable` / `compact`)
- Default partner persona (`teach` / `critical` / `peer`)
- Audio & Voice settings (`voice_guidance_enabled`, `mic_off_by_default`, `audio_input_device`, `audio_output_device`, `push_to_talk_shortcut`)
- Custom `keybindings_json`

### 3. [`003_gemini_provider.sql`](../src-tauri/migrations/003_gemini_provider.sql) — Gemini Provider Constraint Upgrade

Rebuilds `llm_providers` safely on existing databases so the `provider` `CHECK` constraint expands from `'anthropic', 'openai', 'ollama', 'custom'` to include `'gemini'` without data loss.

### 4. [`004_layout_dimensions.sql`](../src-tauri/migrations/004_layout_dimensions.sql) — Workspace Pixel Dimensions

Adds `sidebar_width_px`, `ai_panel_width_px`, and `bottom_panel_height_px` columns to `workspace_layout` so split-pane dimensions sync cleanly to SQLite alongside open/collapsed panel flags.

### 5. [`005_mcp_servers.sql`](../src-tauri/migrations/005_mcp_servers.sql) — External MCP Host Bridge Registry

Stores registered `stdio` and `http` JSON-RPC 2.0 MCP servers (`name`, `transport`, `command_or_url`, `args_json`, `enabled`) for discovery and Policy-Firewall-gated invocation inside `Workspace.tsx`.

---

## Encrypted Secrets Vault (`vault.rs`)

Sensitive tokens (API keys and OAuth/PAT credentials) are **never stored inside `bankai.db`**. Instead:

1. On startup, `SecretVault::open(&data_dir)` loads or generates a 256-bit random master key (`vault.key`) in the OS user data directory.
2. Saving a secret (`save_secret`) generates a **fresh 96-bit (`12`-byte) CSPRNG nonce** (`OsRng`), encrypts the UTF-8 secret with **AES-256-GCM**, and writes hex-encoded `nonce_hex` + `ciphertext_hex` entries into `bankai.vault` under a mutex lock.
3. Database records only reference the logical `secret_ref` identifier, and Privacy & Data settings allow deleting individual accounts, providers, or clearing local history (`clear_local_history`) cleanly.
