# 2. Architecture & Technology Stack

## High-Level System Architecture

Bankai follows a **local-first desktop hybrid architecture**: a reactive React 18 frontend communicates over typed IPC channels with a native Rust backend hosted by **Tauri 2**.

```mermaid
flowchart TB
  subgraph FE["Frontend Layer (Vite 6 + React 18 + TypeScript 5.7)"]
    APP["App.tsx (Theme, Preferences, Navigation)"]
    WS["Workspace.tsx (Split Layout & Tab State)"]
    AI["AiPartnerPanel.tsx (Chat, Tools, Subagent Inbox, Voice)"]
    ED["CodeEditor.tsx & TerminalPanel.tsx"]
    API["tauriApi.ts (Unified Backend Client)"]
    HTTPAD["httpAdapter.ts (Browser/Node HTTP Bridge)"]
    WORKER["neuralVoiceWorker.ts (Whisper tiny.en ONNX Web Worker)"]
  end

  subgraph BE["Native Rust Core (src-tauri/src/)"]
    LIB["lib.rs (Tauri Command Router & Linux WebKitGTK Setup)"]
    DB["db.rs (SQLite WAL + Migrations)"]
    VAULT["vault.rs (AES-256-GCM Secret Storage)"]
    PROJ["projects.rs (Git Clone, FS Tree, File R/W, Search, Profile Detector)"]
    IDX["indexer.rs (Multi-Language Symbol & Call-Graph Indexer)"]
    PTY["pty.rs (portable-pty Shell Daemon)"]
    PROXY["http_proxy.rs (reqwest Client + WebviewWindow Cookie Clearance)"]
    VMOD["voice_models.rs (Piper + Whisper Asset Downloader & SHA-256 Verifier)"]
    VAUD["voice_audio.rs (PulseAudio Capture/Playback + Piper Synthesis)"]
  end

  APP --> WS
  WS --> ED
  WS --> AI
  AI --> WORKER
  AI --> API
  WS --> API
  API -->|Tauri IPC| LIB
  API -->|Vitest / Web Fallback| HTTPAD
  LIB --> DB
  LIB --> VAULT
  LIB --> PROJ
  LIB --> IDX
  LIB --> PTY
  LIB --> PROXY
  LIB --> VMOD
  LIB --> VAUD
```

---

## Technology Choices & Rationale

| Technology | Why Bankai Uses It | Alternatives Rejected |
| :--- | :--- | :--- |
| **Tauri 2 (`2.x`)** | Uses OS native WebViews (WebKitGTK on Linux, WebView2 on Windows, WKWebView on macOS) with a Rust backend, keeping memory footprint small while giving safe multithreaded native access to `git`, SQLite, crypto, PTYs, and audio binaries. | **Electron**: Bundles a full Chromium binary (~150 MB overhead + extra RAM) and still requires native Node addons for PTY/SQLite. |
| **React 18 + TypeScript 5.7 + Vite 6** | Fast HMR, strict type checking across frontend-backend DTO contracts (`src/features/backend/types.ts`), and mature Testing Library support. | Untyped JS / heavier meta-frameworks that complicate Tauri static bundling. |
| **Tailwind CSS 3.4 + CSS RGB Vars (`theme.css`)** | Stores semantic tokens (`--bg-app-base`, `--text-primary`, `--alert-error-text`, etc.) in `src/styles/theme.css` so switching `data-theme="dark" / "light"` repaints the entire IDE + terminal + settings without component overrides. | Hardcoded hex utility classes (which break light/dark theme contrast). |
| **`rusqlite` (`0.32`, `bundled`)** | Zero external runtime dependency; compiles SQLite directly into the Rust binary with WAL mode and `PRAGMA foreign_keys = ON`. | External database daemons or JSON flat files (no transactional integrity). |
| **`aes-gcm` + `rand` (`vault.rs`)** | Authenticated encryption for API keys & PATs at rest in `bankai.vault` with fresh 12-byte nonces per secret write and 256-bit key (`vault.key`). | Storing credentials in `localStorage` or unencrypted SQLite columns. |
| **`portable-pty` + `@xterm/xterm`** | Spawns real OS login shells (`bash`/`zsh`/PowerShell) connected to interactive xterm canvases inside both the bottom panel and full editor tabs. | Executing single `sh -c` commands without interactive TTY state, ANSI colors, or resize events. |
| **`reqwest` (`0.13`, rustls) + `http_proxy.rs`** | Bypasses WebView CORS restrictions cleanly, verifies TLS cleanly, streams SSE responses via Tauri channels (`proxy_http_stream`), and integrates a visible `WebviewWindow` cookie-clearance fallback for reverse-proxied self-hosted Git servers. | Direct browser `fetch()` from the WebView (blocked by CORS on Anthropic, Gemini, GitLab, and self-hosted Forgejo). |
| **Piper TTS (native binary) + Whisper (`@huggingface/transformers`)** | Piper synthesizes natural neural speech in ~100–300 ms as native WAV audio without locking WebAssembly threads; Whisper `tiny.en` quantized ONNX transcribes recorded 16 kHz audio locally in a background worker (`neuralVoiceWorker.ts`). | **Kokoro-82M WASM**: Hung/timed out during WebAssembly ONNX initialization and phonemization in WebKitGTK threads. **Web Speech API alone**: Lacks reliable offline voices on Linux/WSL. |

---

## Dual-Runtime Abstraction (`tauriApi.ts` & `httpAdapter.ts`)

Every frontend module reads and writes backend state through `backendApi` in [`src/features/backend/tauriApi.ts`](../src/features/backend/tauriApi.ts):

- **Tauri Desktop Runtime (`isTauriRuntime() === true`)**: Invokes native Rust commands via `@tauri-apps/api/core` (`invoke(...)` and `Channel`).
- **Browser / Vitest Test Runtime**: Services accept explicit dependency injection (`WorkspaceService`, `AiPartnerService`, `ProjectLauncher` props) or proxy HTTP calls cleanly via [`httpAdapter.ts`](../src/features/backend/httpAdapter.ts) against Node `http` mock servers. This enables fast, deterministic Vitest testing without mocking away real HTTP payloads.

---

## Security & Process Isolation Boundaries

1. **Path Traversal Protection**: File actions (`actions.ts`) and read-only tools (`toolRegistry.ts`) resolve every AI-supplied path through `resolveWorkspaceActionPath(rawPath, knownFiles)` against indexed repository paths before hitting `read_workspace_file` or `git_file_diff`. Backend helpers in `projects.rs` canonicalize paths inside the repository root.
2. **Linux WebKitGTK Compatibility (`lib.rs`)**: On Linux/WSL2, `lib.rs` sets `WEBKIT_DISABLE_DMABUF_RENDERER=1` when unset to prevent black-screen EGL/DRI2 GPU failures, enables `set_enable_media_stream(true)`, and auto-approves `UserMediaPermissionRequest` and `DeviceInfoPermissionRequest` inside the trusted local WebView.
3. **Secret Separation**: `git_accounts.secret_ref` and `llm_providers.secret_ref` store opaque keys pointing into `vault.rs` rather than persisting secrets inside `bankai.db`.
