# 4. IDE Workspace, Symbol Indexer & Terminal

[`Workspace.tsx`](../src/components/workspace/Workspace.tsx) orchestrates a 3-region IDE shell wrapped by `TopMenuBar`, `ActivityBar`, `SplitHandle`, and `StatusBar`.

```mermaid
flowchart LR
  ACT["ActivityBar<br/>(Explorer, Search, Source Control, Testing, Extensions, Settings)"] --> SIDE["PrimarySidebar<br/>(Collapsible Tree / Search / Diff / Build Runners)"]
  SIDE -->|SplitHandle| CENTER["Center Column"]
  subgraph CENTER["Center Column"]
    TABS["Multi-Tab Editor Bar<br/>(Files + Editor Terminal Tabs)"]
    EDIT["CodeEditor.tsx<br/>(#4066b3 Sync Highlight + Font Scaling)"]
    DOCK["TerminalPanel.tsx<br/>(Terminal / Output / Problems, Maximize/Restore)"]
  end
  CENTER -->|SplitHandle| PARTNER["AiPartnerPanel.tsx<br/>(Teach / Critical / Peer + Voice + Tools)"]
```

---

## Workspace Layout & Full-Range Split Resizing

- **Split Handles (`SplitHandle.tsx`)**: Horizontal and vertical drag splitters allow resizing:
  - **Primary Sidebar width**: Dragging toward the window edge expands freely up to the edge of the workspace row; dragging inward below the collapse threshold (`< 72px`) automatically collapses the sidebar drawer while preserving the `ActivityBar` icons so clicking any icon reopens it smoothly.
  - **Bottom Terminal Dock height**: Dragging resizes up to the top of the workspace, or clicking **Maximize / Restore** expands the dock cleanly over the editor.
  - **AI Partner Panel width**: Resizes from compact side rail up to near-full width.
- **Persistence**: Current dimensions (`sidebarWidthPx`, `aiPanelWidthPx`, `bottomPanelHeightPx`) persist across sessions in `localStorage`, while tab open/active state syncs to SQLite via `upsert_open_tab`, `close_open_tab`, and `list_open_tabs`.

---

## Code Editor & Real-Time Highlight Sync (`CodeEditor.tsx`)

- **Proportional Gutter & Font Scaling**: Adjusting Appearance font size (`10px`–`28px`) scales both the code text and the line-number gutter width dynamically without clipping multi-digit line numbers.
- **Line-Range Selection & Context Attachment**: Clicking a line or Shift-clicking a range highlights those lines with Bankai's `#4066b3` synchronized accent and surfaces an `"Ask Partner"` selection trigger that attaches that exact line snippet to the AI chat composer.
- **Quick Open (`QuickOpenModal.tsx`) & Find-in-File**: Top Menu commands (`File -> Quick Open`, `Edit -> Find`, `View -> Toggle Terminal`, `Terminal -> New Terminal / Open Terminal in Editor Tab`, `Help -> Contribution Policy`) wire cleanly into the active workspace state.

---

## Multi-Language Symbol Indexer & Call Graph (`src-tauri/src/indexer.rs`)

When a repository is opened or re-indexed (`index_project`):

1. `indexer.rs` walks non-ignored source files cleanly using `walkdir`, detects language by extension, counts lines, hashes content (`sha2`), and extracts symbol definitions (`function`, `method`, `struct`, `class`, `enum`, `interface`, `module`, `const`) along with line spans.
2. A second pass extracts call sites and references into `symbol_edges` (`call`, `import`, `implement`, `type_ref`).
3. Both the UI Search view and the AI Partner ground queries against `query_indexed_symbols` and `get_symbol_references`, ensuring symbol names and line ranges come from the indexed repository rather than LLM guesses.

---

## Embedded Multi-Terminal (`pty.rs` & `LivePtyTerminal.tsx`)

- **Backend Daemon (`src-tauri/src/pty.rs`)**: `PtyManager` spawns native OS PTYs using `portable-pty` (`pty_spawn`), streams UTF-8 shell output to the frontend via Tauri events, and handles `pty_write`, `pty_resize(cols, rows)`, and `pty_kill` cleanly on tab close or project switch.
- **Dual Placement**: Terminals run both inside the bottom `TerminalPanel` (multi-tab alongside `Output` logs and `Problems`) **and** as full-height tabs directly inside the main Editor tab bar (`Open Terminal in Editor Tab`).
- **Build & Test Runners**: `PrimarySidebar.tsx` detects project manifests (`Cargo.toml`, `package.json`, `CMakeLists.txt`) and dispatches build/test commands directly into the active PTY session.

---

## Git Status & Diff Inspection

- `git_workspace_status` lists modified, untracked, and staged paths cleanly inside Source Control in `PrimarySidebar.tsx`.
- Clicking a changed file invokes `git_file_diff` and opens an inline unified diff modal inside `Workspace.tsx`.
