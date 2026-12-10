# Bankai — Open Source Contribution Environment

Bankai is a desktop **Open Source Contribution Environment** built with **Tauri 2**, **React 18**, **TypeScript**, and **Rust**. Rather than acting as an autonomous code generator that writes patches on your behalf, Bankai pairs a local IDE workspace (multi-tab editor, symbol call-graph indexer, embedded `portable-pty` terminals, and Git diff inspector) with a **policy-aware AI Partner** (`Teach`, `Critical`, and `Peer` modes) and a **local-first neural voice pipeline** (`Piper TTS` + `Whisper tiny.en`).

## Core Principles

- **Inviolable Human Authorship**: Bankai enforces an architectural boundary in AI orchestration (`promptBuilder.ts`) and read-only repository tools (`toolRegistry.ts`): the AI guides, traces symbols, explains architecture, critiques diffs, and cites exact `file:line` locations — **humans write and author every commit**.
- **Strict / Standard / Permissive Contribution Profiles**: Automatically inspects repository policy files (`CONTRIBUTING.md`, `.bankai/profile.json`) via `projects.rs` so strict open-source repositories never receive disallowed AI-generated text.
- **Local-First Privacy & Security**: Project history, symbol indexes, chat transcripts, and preferences stay in a local SQLite database (`rusqlite`), while API keys and Git credentials live in an **AES-256-GCM encrypted vault** (`bankai.vault`) rather than plain text.
- **Real-Time Editor Synchronization**: Spoken or written walkthroughs emit structured `<bankai_action>` tags that automatically open files, scroll to lines, and apply `#4066b3` synchronized editor highlights.

## Technology Stack

| Layer | Technology | Version | Purpose |
| :--- | :--- | :--- | :--- |
| Desktop Runtime | Tauri (Rust) | `2.x` (`@tauri-apps/api ^2.2.0`) | Lightweight native WebView shell, IPC, filesystem, crypto, PTY, audio |
| Frontend UI | React + TypeScript + Vite | `React 18.3.1`, `TS 5.7.3`, `Vite 6.4.0` | Componentized IDE, Setup Wizard, Project Launcher, Settings |
| Styling | Tailwind CSS + CSS Custom Properties | `3.4.17` | Theme tokens for Dark and Light modes (`src/styles/theme.css`) |
| Embedded Database | SQLite (`rusqlite` bundled) | `0.32` | WAL-mode persistence across 3 migrations |
| Secrets Vault | `aes-gcm` + `rand` | `0.10` / `0.8` | Per-entry 96-bit random nonce AES-256-GCM secret storage |
| Native HTTP / TLS | `reqwest` (rustls, HTTP/2) | `0.13` |CORS-free Git/LLM API proxying + interactive WebView host verification |
| Terminal Emulation | `portable-pty` + `@xterm/xterm` | `0.8` / `5.5.0` | Cross-platform interactive shells in bottom dock & editor tabs |
| Local Voice Stack | Piper Native TTS + Whisper (`@huggingface/transformers`) | `Piper 2023.11.14-2` / `3.3.1` | Fast native speech synthesis (`en_US-lessac-medium`) + local ONNX STT |
| Testing | Vitest + Testing Library + Cargo Test | `Vitest 5.1.2`, `jsdom 26.0.0` | Unit & UI integration tests with real local HTTP loopback servers |

## Architecture at a Glance

```mermaid
flowchart LR
  UI["React 18 UI<br/>(Workspace, AI Partner, Settings)"] -->|IPC invoke / events| TAURI["Tauri 2 Rust Core<br/>(src-tauri/src/lib.rs)"]
  UI -->|Browser fallback HTTP| ADAPT["httpAdapter.ts"]
  TAURI --> DB["SQLite (WAL + FKs)<br/>db.rs"]
  TAURI --> VAULT["AES-256-GCM Vault<br/>vault.rs"]
  TAURI --> PTY["portable-pty Daemon<br/>pty.rs"]
  TAURI --> PROXY["reqwest HTTP Proxy<br/>http_proxy.rs"]
  TAURI --> VOICE["Piper TTS & PulseAudio<br/>voice_models.rs / voice_audio.rs"]
  UI -->|Web Worker| WHISPER["Whisper tiny.en ONNX<br/>neuralVoiceWorker.ts"]
```

## Quick Start

### Prerequisites

- **Node.js** 18+ and **npm**
- **Rust toolchain** (`rustc >= 1.75.0`, `cargo`)
- **Linux / WSL2 Desktop Dependencies** (for Tauri + WebKitGTK + audio): `libwebkit2gtk-4.1-dev`, `pulseaudio-utils` (`parec` / `pacat` / `pactl` for native mic & WAV playback)

### Development & Verification Commands

```bash
# Install JavaScript dependencies (skips optional CUDA native downloads cleanly via .npmrc)
npm install

# Run frontend TypeScript check and Vitest suite
npx tsc --noEmit && npm test

# Run Rust backend unit tests
cd src-tauri && cargo test --lib && cd ..

# Launch full desktop application in dev mode
npm run tauri dev
```

## Documentation (`docs/`)

Every subsystem is documented in detail under [`docs/`](./docs/):

1. [Overview, Philosophy & Onboarding](./docs/01-overview-and-philosophy.md) — Human authorship invariant, partner personas, contribution tiers, and 4-step wizard
2. [Architecture & Technology Stack](./docs/02-architecture-and-tech-stack.md) — Tauri IPC boundary, dual runtime support, security model, and technology rationale
3. [Database Schema & Encrypted Vault](./docs/03-database-and-storage.md) — SQLite migrations (`001`–`003`), ER diagram, and `bankai.vault` encryption
4. [IDE Workspace, Indexer & Terminal](./docs/04-ide-workspace-and-indexer.md) — Code editor, call-graph indexing, `#4066b3` highlights, `portable-pty`, and split resizing
5. [AI Partner Orchestrator & Multi-Provider LLM](./docs/05-ai-orchestrator-and-providers.md) — Anthropic, OpenAI, Gemini, Ollama, Custom APIs, bounded tool loop, and async subagent inbox
6. [Voice Pipeline & Local Neural Voice Pack](./docs/06-voice-pipeline-and-audio.md) — Native Piper TTS, Whisper tiny.en worker, RMS visualizer, self-echo guard, barge-in, and Push-to-Talk
7. [Git Providers, OAuth & Host Verification](./docs/07-git-providers-and-auth.md) — GitHub, GitLab, self-hosted Forgejo/Gitea, PKCE OAuth, and WebView clearance proxy
8. [Testing Strategy, Design System & Roadmap](./docs/08-testing-and-development-guide.md) — Vitest loopback servers, Cargo unit tests, theme CSS tokens, and remaining roadmap items
