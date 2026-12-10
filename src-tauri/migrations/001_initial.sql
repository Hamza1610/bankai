-- Bankai SQLite Initial Schema (v1)
-- Enforces strict foreign key cascades, domain CHECK constraints, and indexed lookups.

CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    local_path TEXT NOT NULL UNIQUE,
    remote_url TEXT,
    provider TEXT CHECK (provider IN ('github', 'gitlab', 'forgejo', 'local') OR provider IS NULL),
    is_git_repo INTEGER NOT NULL DEFAULT 0 CHECK (is_git_repo IN (0, 1)),
    active_branch TEXT,
    status TEXT NOT NULL DEFAULT 'ready' CHECK (status IN ('ready', 'missing', 'cloning', 'error')),
    is_active INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0, 1)),
    ast_symbol_count INTEGER NOT NULL DEFAULT 0 CHECK (ast_symbol_count >= 0),
    last_opened_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL
);

-- Enforce at most one active project at the database level
CREATE UNIQUE INDEX IF NOT EXISTS idx_projects_single_active
    ON projects(is_active) WHERE is_active = 1;

CREATE INDEX IF NOT EXISTS idx_projects_last_opened
    ON projects(last_opened_at DESC);

CREATE TABLE IF NOT EXISTS activities (
    id TEXT PRIMARY KEY,
    project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
    event_type TEXT NOT NULL CHECK (
        event_type IN (
            'project_cloned',
            'project_opened',
            'indexed',
            'tests_run',
            'git_connected',
            'ai_connected',
            'commit_reviewed'
        )
    ),
    title TEXT NOT NULL,
    subtitle TEXT,
    tone TEXT NOT NULL DEFAULT 'neutral' CHECK (tone IN ('neutral', 'success', 'warning', 'error')),
    created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_activities_created
    ON activities(created_at DESC);

CREATE TABLE IF NOT EXISTS git_accounts (
    id TEXT PRIMARY KEY,
    provider TEXT NOT NULL CHECK (provider IN ('github', 'gitlab', 'forgejo')),
    instance_url TEXT NOT NULL,
    username TEXT NOT NULL,
    display_name TEXT,
    email TEXT,
    avatar_url TEXT,
    auth_method TEXT NOT NULL CHECK (auth_method IN ('pat', 'oauth')),
    scopes_json TEXT NOT NULL DEFAULT '[]',
    secret_ref TEXT NOT NULL,
    is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
    connected_at INTEGER NOT NULL,
    UNIQUE(provider, instance_url, username)
);

CREATE TABLE IF NOT EXISTS llm_providers (
    id TEXT PRIMARY KEY,
    provider TEXT NOT NULL CHECK (provider IN ('anthropic', 'openai', 'gemini', 'ollama', 'custom')),
    endpoint_url TEXT NOT NULL,
    selected_model TEXT NOT NULL,
    explanation_model TEXT NOT NULL,
    voice_partner_mode TEXT NOT NULL,
    voice_supported INTEGER NOT NULL DEFAULT 0 CHECK (voice_supported IN (0, 1)),
    secret_ref TEXT,
    is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
    last_verified_at INTEGER NOT NULL,
    UNIQUE(provider, endpoint_url)
);

CREATE TABLE IF NOT EXISTS contribution_profiles (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL UNIQUE REFERENCES projects(id) ON DELETE CASCADE,
    policy_tier TEXT NOT NULL DEFAULT 'standard' CHECK (policy_tier IN ('strict', 'standard', 'permissive')),
    allow_ai_commit_text INTEGER NOT NULL DEFAULT 0 CHECK (allow_ai_commit_text IN (0, 1)),
    allow_ai_pr_text INTEGER NOT NULL DEFAULT 0 CHECK (allow_ai_pr_text IN (0, 1)),
    source_path TEXT,
    rules_json TEXT NOT NULL DEFAULT '{}',
    updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS indexed_files (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    relative_path TEXT NOT NULL,
    language TEXT,
    line_count INTEGER NOT NULL DEFAULT 0 CHECK (line_count >= 0),
    content_hash TEXT NOT NULL,
    last_modified_ms INTEGER NOT NULL,
    indexed_at INTEGER NOT NULL,
    UNIQUE(project_id, relative_path)
);

CREATE TABLE IF NOT EXISTS indexed_symbols (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    file_id TEXT NOT NULL REFERENCES indexed_files(id) ON DELETE CASCADE,
    symbol_name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (
        kind IN ('function', 'method', 'struct', 'class', 'enum', 'interface', 'module', 'const')
    ),
    signature TEXT,
    start_line INTEGER NOT NULL CHECK (start_line >= 1),
    end_line INTEGER NOT NULL CHECK (end_line >= start_line)
);

CREATE INDEX IF NOT EXISTS idx_symbols_project_name
    ON indexed_symbols(project_id, symbol_name);

CREATE INDEX IF NOT EXISTS idx_symbols_file
    ON indexed_symbols(file_id);

CREATE TABLE IF NOT EXISTS symbol_edges (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    source_file_id TEXT NOT NULL REFERENCES indexed_files(id) ON DELETE CASCADE,
    source_symbol_id TEXT REFERENCES indexed_symbols(id) ON DELETE CASCADE,
    target_symbol_name TEXT NOT NULL,
    target_symbol_id TEXT REFERENCES indexed_symbols(id) ON DELETE SET NULL,
    edge_kind TEXT NOT NULL CHECK (edge_kind IN ('call', 'import', 'implement', 'type_ref')),
    line_number INTEGER NOT NULL CHECK (line_number >= 1)
);

CREATE INDEX IF NOT EXISTS idx_edges_target
    ON symbol_edges(project_id, target_symbol_name);

CREATE TABLE IF NOT EXISTS workspace_layout (
    project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
    active_sidebar_tab TEXT NOT NULL DEFAULT 'explorer',
    sidebar_open INTEGER NOT NULL DEFAULT 1 CHECK (sidebar_open IN (0, 1)),
    ai_panel_open INTEGER NOT NULL DEFAULT 1 CHECK (ai_panel_open IN (0, 1)),
    bottom_panel_open INTEGER NOT NULL DEFAULT 1 CHECK (bottom_panel_open IN (0, 1)),
    active_bottom_tab TEXT NOT NULL DEFAULT 'terminal',
    active_chat_session_id TEXT,
    updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS open_tabs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    relative_path TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0, 1)),
    cursor_line INTEGER NOT NULL DEFAULT 1 CHECK (cursor_line >= 1),
    cursor_col INTEGER NOT NULL DEFAULT 1 CHECK (cursor_col >= 1),
    scroll_top INTEGER NOT NULL DEFAULT 0 CHECK (scroll_top >= 0),
    sort_order INTEGER NOT NULL DEFAULT 0,
    UNIQUE(project_id, relative_path)
);

CREATE TABLE IF NOT EXISTS chat_sessions (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT 'teach' CHECK (mode IN ('teach', 'critical', 'peer')),
    linked_file TEXT,
    linked_start_line INTEGER,
    linked_end_line INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    CHECK (
        (linked_start_line IS NULL AND linked_end_line IS NULL)
        OR (linked_start_line >= 1 AND linked_end_line >= linked_start_line)
    )
);

CREATE TABLE IF NOT EXISTS chat_messages (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('user', 'partner')),
    persona_mode TEXT NOT NULL CHECK (persona_mode IN ('teach', 'critical', 'peer')),
    model_used TEXT,
    content TEXT NOT NULL,
    actions_json TEXT NOT NULL DEFAULT '[]',
    created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_session
    ON chat_messages(session_id, created_at ASC);

CREATE TABLE IF NOT EXISTS chat_message_contexts (
    id TEXT PRIMARY KEY,
    message_id TEXT NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
    context_kind TEXT NOT NULL CHECK (context_kind IN ('file', 'selection', 'symbol', 'diff', 'issue')),
    relative_path TEXT,
    start_line INTEGER,
    end_line INTEGER,
    label TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS test_runs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    suite_name TEXT NOT NULL,
    command TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('running', 'passed', 'failed', 'error')),
    passed_count INTEGER NOT NULL DEFAULT 0 CHECK (passed_count >= 0),
    failed_count INTEGER NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
    duration_ms INTEGER,
    created_at INTEGER NOT NULL
);
