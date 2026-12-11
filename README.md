# Bankai — Open Source Contribution Environment (`v1.0.0`)

Bankai is a desktop **Open Source Contribution Environment** built with **Tauri 2**, **React 18**, **TypeScript**, and **Rust**. Rather than acting as an autonomous code generator that writes patches on your behalf, Bankai pairs a local IDE workspace (multi-tab editor, symbol call-graph indexer, embedded `portable-pty` terminals, and Git diff inspector) with a **policy-aware AI Partner** (`Teach`, `Critical`, and `Peer` modes) and a **local-first neural voice pipeline** (`Piper TTS` + `Whisper tiny.en`).

## Download Installers (`v1.0.0`)

Download the installer for your operating system directly from **[GitHub Releases (`v1.0.0`)](https://github.com/Hamza1610/bankai/releases/latest)** *(maintained by Muhammad Hamza · [@Hamza1610](https://github.com/Hamza1610); local Windows/Linux builds are also staged under `releases/`)*:

| Operating System | Architecture | Installer / Package | Direct Release Asset (`v1.0.0`) |
| :--- | :--- | :--- | :--- |
| **Windows** | `x86_64` | NSIS Setup (`.exe`) | [`bankai_1.0.0_x64-setup.exe`](https://github.com/Hamza1610/bankai/releases/download/v1.0.0/bankai_1.0.0_x64-setup.exe) |
| **Windows** | `x86_64` | MSI Installer (`.msi`) | [`bankai_1.0.0_x64_en-US.msi`](https://github.com/Hamza1610/bankai/releases/download/v1.0.0/bankai_1.0.0_x64_en-US.msi) |
| **macOS** | Apple Silicon (`arm64`) | Disk Image (`.dmg`) | [`bankai_1.0.0_aarch64.dmg`](https://github.com/Hamza1610/bankai/releases/download/v1.0.0/bankai_1.0.0_aarch64.dmg) |
| **macOS** | Intel (`x86_64`) | Disk Image (`.dmg`) | [`bankai_1.0.0_x64.dmg`](https://github.com/Hamza1610/bankai/releases/download/v1.0.0/bankai_1.0.0_x64.dmg) |
| **Linux (Debian/Ubuntu)** | `amd64` | Debian Package (`.deb`) | [`bankai_1.0.0_amd64.deb`](https://github.com/Hamza1610/bankai/releases/download/v1.0.0/bankai_1.0.0_amd64.deb) |
| **Linux (Fedora/RHEL)** | `x86_64` | RPM Package (`.rpm`) | [`bankai-1.0.0-1.x86_64.rpm`](https://github.com/Hamza1610/bankai/releases/download/v1.0.0/bankai-1.0.0-1.x86_64.rpm) |
| **Linux (Portable)** | `amd64` | AppImage (`.AppImage`) | [`bankai_1.0.0_amd64.AppImage`](https://github.com/Hamza1610/bankai/releases/download/v1.0.0/bankai_1.0.0_amd64.AppImage) |

> **Automated Multi-OS Releases**: Pushing a tag such as `v1.0.0` triggers [`.github/workflows/release.yml`](./.github/workflows/release.yml) to compile native installers for Windows, macOS (Apple Silicon + Intel), and Linux automatically and attach all binaries to the GitHub Release.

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

## Compile From Source (Windows, macOS, Linux)

All targets require **Node.js 18+**, **npm**, and **Rust (`rustc >= 1.75.0`, `cargo`)**.

### Windows (`x86_64`)
1. Install **Microsoft C++ Build Tools** (Desktop development with C++) and **WebView2 Runtime** (preinstalled on Windows 10/11).
2. Run:
   ```powershell
   npm install
   npm run tauri build
   ```
3. Installers are emitted under:
   - `src-tauri/target/release/bundle/nsis/bankai_1.0.0_x64-setup.exe`
   - `src-tauri/target/release/bundle/msi/bankai_1.0.0_x64_en-US.msi`

### Linux (Ubuntu / Debian / Fedora)
1. Install Tauri 2 system libraries + PulseAudio CLI tools for native mic & WAV output:
   ```bash
   sudo apt update && sudo apt install -y \
     libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev \
     patchelf libssl-dev libgtk-3-dev build-essential pulseaudio-utils
   ```
2. Build packages *(inside containers or WSL2 without `/dev/fuse`, prefix with `APPIMAGE_EXTRACT_AND_RUN=1`)*:
   ```bash
   npm install
   npm run tauri build
   ```
3. Packages are emitted under:
   - `src-tauri/target/release/bundle/deb/bankai_1.0.0_amd64.deb`
   - `src-tauri/target/release/bundle/rpm/bankai-1.0.0-1.x86_64.rpm`
   - `src-tauri/target/release/bundle/appimage/bankai_1.0.0_amd64.AppImage`

### macOS (Apple Silicon & Intel)
1. Install Xcode Command Line Tools (`xcode-select --install`).
2. Add Rust targets if cross-compiling between Apple Silicon and Intel:
   ```bash
   rustup target add aarch64-apple-darwin x86_64-apple-darwin
   ```
3. Build `.app` & `.dmg` installer:
   ```bash
   npm install
   npm run tauri build -- --target aarch64-apple-darwin   # Apple Silicon
   npm run tauri build -- --target x86_64-apple-darwin    # Intel
   ```
4. Disk images are emitted under `src-tauri/target/<target>/release/bundle/dmg/`.

## Documentation (`docs/`)

Every subsystem is documented in detail under [`docs/`](./docs/):

1. [Overview, Philosophy & Onboarding](./docs/01-overview-and-philosophy.md) — Human authorship invariant, partner personas, contribution tiers, and 4-step wizard
2. [Architecture & Technology Stack](./docs/02-architecture-and-tech-stack.md) — Tauri IPC boundary, dual runtime support, security model, and technology rationale
3. [Database Schema & Encrypted Vault](./docs/03-database-and-storage.md) — SQLite migrations (`001`–`005`), ER diagram, and `bankai.vault` encryption
4. [IDE Workspace, Indexer & Terminal](./docs/04-ide-workspace-and-indexer.md) — Code editor, call-graph indexing, `#4066b3` highlights, `portable-pty`, and split resizing
5. [AI Partner Orchestrator & Multi-Provider LLM](./docs/05-ai-orchestrator-and-providers.md) — Anthropic, OpenAI, Gemini, Ollama, Custom APIs, bounded tool loop, and async subagent inbox
6. [Voice Pipeline & Local Neural Voice Pack](./docs/06-voice-pipeline-and-audio.md) — Native Piper TTS, Whisper tiny.en worker, RMS visualizer, self-echo guard, barge-in, and Push-to-Talk
7. [Git Providers, OAuth & Host Verification](./docs/07-git-providers-and-auth.md) — GitHub, GitLab, self-hosted Forgejo/Gitea, PKCE OAuth, and WebView clearance proxy
8. [Testing Strategy, Design System & Roadmap](./docs/08-testing-and-development-guide.md) — Vitest loopback servers, Cargo unit tests, theme CSS tokens, and remaining roadmap items
