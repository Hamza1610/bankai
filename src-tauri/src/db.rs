use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use uuid::Uuid;

const MIGRATION_001: &str = include_str!("../migrations/001_initial.sql");
const MIGRATION_002: &str = include_str!("../migrations/002_preferences.sql");
const MIGRATION_003: &str = include_str!("../migrations/003_gemini_provider.sql");
const MIGRATION_004: &str = include_str!("../migrations/004_layout_dimensions.sql");
const MIGRATION_005: &str = include_str!("../migrations/005_mcp_servers.sql");

pub fn current_time_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectRecord {
    pub id: String,
    pub name: String,
    pub local_path: String,
    pub remote_url: Option<String>,
    pub provider: Option<String>,
    pub is_git_repo: bool,
    pub active_branch: Option<String>,
    pub status: String,
    pub is_active: bool,
    pub ast_symbol_count: i64,
    pub last_opened_at: i64,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityRecord {
    pub id: String,
    pub project_id: Option<String>,
    pub event_type: String,
    pub title: String,
    pub subtitle: Option<String>,
    pub tone: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitAccountRecord {
    pub id: String,
    pub provider: String,
    pub instance_url: String,
    pub username: String,
    pub display_name: Option<String>,
    pub email: Option<String>,
    pub avatar_url: Option<String>,
    pub auth_method: String,
    pub scopes_json: String,
    pub secret_ref: String,
    pub is_default: bool,
    pub connected_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LlmProviderRecord {
    pub id: String,
    pub provider: String,
    pub endpoint_url: String,
    pub selected_model: String,
    pub explanation_model: String,
    pub voice_partner_mode: String,
    pub voice_supported: bool,
    pub secret_ref: Option<String>,
    pub is_default: bool,
    pub last_verified_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContributionProfileRecord {
    pub id: String,
    pub project_id: String,
    pub policy_tier: String,
    pub allow_ai_commit_text: bool,
    pub allow_ai_pr_text: bool,
    pub source_path: Option<String>,
    pub rules_json: String,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexedSymbolRecord {
    pub id: String,
    pub project_id: String,
    pub file_id: String,
    pub relative_path: String,
    pub symbol_name: String,
    pub kind: String,
    pub signature: Option<String>,
    pub start_line: i64,
    pub end_line: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SymbolEdgeRecord {
    pub id: String,
    pub project_id: String,
    pub relative_path: String,
    pub target_symbol_name: String,
    pub edge_kind: String,
    pub line_number: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceLayoutRecord {
    pub project_id: String,
    pub active_sidebar_tab: String,
    pub sidebar_open: bool,
    pub ai_panel_open: bool,
    pub bottom_panel_open: bool,
    pub active_bottom_tab: String,
    pub active_chat_session_id: Option<String>,
    #[serde(default)]
    pub sidebar_width_px: Option<i64>,
    #[serde(default)]
    pub ai_panel_width_px: Option<i64>,
    #[serde(default)]
    pub bottom_panel_height_px: Option<i64>,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenTabRecord {
    pub id: String,
    pub project_id: String,
    pub relative_path: String,
    pub is_active: bool,
    pub cursor_line: i64,
    pub cursor_col: i64,
    pub scroll_top: i64,
    pub sort_order: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatSessionRecord {
    pub id: String,
    pub project_id: String,
    pub title: String,
    pub mode: String,
    pub linked_file: Option<String>,
    pub linked_start_line: Option<i64>,
    pub linked_end_line: Option<i64>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatContextItem {
    pub id: Option<String>,
    pub context_kind: String,
    pub relative_path: Option<String>,
    pub start_line: Option<i64>,
    pub end_line: Option<i64>,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatMessageRecord {
    pub id: String,
    pub session_id: String,
    pub role: String,
    pub persona_mode: String,
    pub model_used: Option<String>,
    pub content: String,
    pub actions_json: String,
    pub contexts: Vec<ChatContextItem>,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TestRunRecord {
    pub id: String,
    pub project_id: String,
    pub suite_name: String,
    pub command: String,
    pub status: String,
    pub passed_count: i64,
    pub failed_count: i64,
    pub duration_ms: Option<i64>,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppPreferencesRecord {
    pub theme: String,
    pub editor_font_size: i64,
    pub interface_density: String,
    pub partner_default_mode: String,
    pub voice_guidance_enabled: bool,
    pub mic_off_by_default: bool,
    pub audio_input_device: String,
    pub audio_output_device: String,
    pub push_to_talk_shortcut: String,
    pub keybindings_json: String,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalDataStatsRecord {
    pub project_count: i64,
    pub activity_count: i64,
    pub indexed_file_count: i64,
    pub indexed_symbol_count: i64,
    pub chat_session_count: i64,
    pub chat_message_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServerRecord {
    pub id: String,
    pub name: String,
    pub transport: String,
    pub command_or_url: String,
    pub args_json: String,
    pub enabled: bool,
    pub created_at: i64,
}

#[derive(Clone)]
pub struct Database {
    conn: Arc<Mutex<Connection>>,
}

impl Database {
    pub fn open(path: &Path) -> Result<Self, String> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create database directory: {e}"))?;
        }

        let conn =
            Connection::open(path).map_err(|e| format!("Failed to open SQLite database: {e}"))?;
        Self::configure_connection(&conn, true)?;
        Self::apply_migrations(&conn)?;

        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
        })
    }

    pub fn open_in_memory() -> Result<Self, String> {
        let conn = Connection::open_in_memory()
            .map_err(|e| format!("Failed to open in-memory SQLite: {e}"))?;
        Self::configure_connection(&conn, false)?;
        Self::apply_migrations(&conn)?;

        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
        })
    }

    fn configure_connection(conn: &Connection, enable_wal: bool) -> Result<(), String> {
        conn.execute_batch("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;")
            .map_err(|e| format!("Failed to apply SQLite connection PRAGMAs: {e}"))?;

        if enable_wal {
            conn.execute_batch("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;")
                .map_err(|e| format!("Failed to enable SQLite WAL mode: {e}"))?;
        }

        Ok(())
    }

    fn apply_migrations(conn: &Connection) -> Result<(), String> {
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS schema_migrations (
                version TEXT PRIMARY KEY,
                applied_at INTEGER NOT NULL
            );",
        )
        .map_err(|e| format!("Failed to create schema_migrations table: {e}"))?;

        let already_applied: Option<String> = conn
            .query_row(
                "SELECT version FROM schema_migrations WHERE version = '001_initial'",
                [],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| format!("Failed to check schema_migrations: {e}"))?;

        if already_applied.is_none() {
            conn.execute_batch(MIGRATION_001)
                .map_err(|e| format!("Failed to apply 001_initial migration: {e}"))?;
            conn.execute(
                "INSERT INTO schema_migrations (version, applied_at) VALUES (?1, ?2)",
                params!["001_initial", current_time_ms()],
            )
            .map_err(|e| format!("Failed to record 001_initial migration: {e}"))?;
        }

        let m002_applied: Option<String> = conn
            .query_row(
                "SELECT version FROM schema_migrations WHERE version = '002_preferences'",
                [],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| format!("Failed to check 002_preferences migration: {e}"))?;

        if m002_applied.is_none() {
            conn.execute_batch(MIGRATION_002)
                .map_err(|e| format!("Failed to apply 002_preferences migration: {e}"))?;
            conn.execute(
                "INSERT INTO schema_migrations (version, applied_at) VALUES (?1, ?2)",
                params!["002_preferences", current_time_ms()],
            )
            .map_err(|e| format!("Failed to record 002_preferences migration: {e}"))?;
        }

        let m003_applied: Option<String> = conn
            .query_row(
                "SELECT version FROM schema_migrations WHERE version = '003_gemini_provider'",
                [],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| format!("Failed to check 003_gemini_provider migration: {e}"))?;

        if m003_applied.is_none() {
            conn.execute_batch(MIGRATION_003)
                .map_err(|e| format!("Failed to apply 003_gemini_provider migration: {e}"))?;
            conn.execute(
                "INSERT INTO schema_migrations (version, applied_at) VALUES (?1, ?2)",
                params!["003_gemini_provider", current_time_ms()],
            )
            .map_err(|e| format!("Failed to record 003_gemini_provider migration: {e}"))?;
        }

        let m004_applied: Option<String> = conn
            .query_row(
                "SELECT version FROM schema_migrations WHERE version = '004_layout_dimensions'",
                [],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| format!("Failed to check 004_layout_dimensions migration: {e}"))?;

        if m004_applied.is_none() {
            let has_workspace_layout: bool = conn
                .query_row(
                    "SELECT COUNT(*) > 0 FROM sqlite_master WHERE type = 'table' AND name = 'workspace_layout'",
                    [],
                    |row| row.get(0),
                )
                .unwrap_or(false);
            if has_workspace_layout {
                conn.execute_batch(MIGRATION_004)
                    .map_err(|e| format!("Failed to apply 004_layout_dimensions migration: {e}"))?;
            }
            conn.execute(
                "INSERT INTO schema_migrations (version, applied_at) VALUES (?1, ?2)",
                params!["004_layout_dimensions", current_time_ms()],
            )
            .map_err(|e| format!("Failed to record 004_layout_dimensions migration: {e}"))?;
        }

        let m005_applied: Option<String> = conn
            .query_row(
                "SELECT version FROM schema_migrations WHERE version = '005_mcp_servers'",
                [],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| format!("Failed to check 005_mcp_servers migration: {e}"))?;

        if m005_applied.is_none() {
            conn.execute_batch(MIGRATION_005)
                .map_err(|e| format!("Failed to apply 005_mcp_servers migration: {e}"))?;
            conn.execute(
                "INSERT INTO schema_migrations (version, applied_at) VALUES (?1, ?2)",
                params!["005_mcp_servers", current_time_ms()],
            )
            .map_err(|e| format!("Failed to record 005_mcp_servers migration: {e}"))?;
        }

        Ok(())
    }

    pub fn with_conn<F, T>(&self, f: F) -> Result<T, String>
    where
        F: FnOnce(&mut Connection) -> Result<T, String>,
    {
        let mut guard = self
            .conn
            .lock()
            .map_err(|_| "SQLite connection mutex poisoned".to_string())?;
        f(&mut guard)
    }

    pub fn upsert_project(
        &self,
        name: &str,
        local_path: &str,
        remote_url: Option<&str>,
        provider: Option<&str>,
        is_git_repo: bool,
        active_branch: Option<&str>,
    ) -> Result<ProjectRecord, String> {
        let now = current_time_ms();
        self.with_conn(|conn| {
            let tx = conn
                .transaction()
                .map_err(|e| format!("Failed to start transaction: {e}"))?;

            tx.execute("UPDATE projects SET is_active = 0 WHERE is_active = 1", [])
                .map_err(|e| format!("Failed to clear active project: {e}"))?;

            let existing_id: Option<String> = tx
                .query_row(
                    "SELECT id FROM projects WHERE local_path = ?1",
                    params![local_path],
                    |row| row.get(0),
                )
                .optional()
                .map_err(|e| format!("Failed to query existing project: {e}"))?;

            let project_id = match existing_id {
                Some(id) => {
                    tx.execute(
                        "UPDATE projects
                         SET name = ?1,
                             remote_url = COALESCE(?2, remote_url),
                             provider = COALESCE(?3, provider),
                             is_git_repo = ?4,
                             active_branch = ?5,
                             status = 'ready',
                             is_active = 1,
                             last_opened_at = ?6
                         WHERE id = ?7",
                        params![
                            name,
                            remote_url,
                            provider,
                            is_git_repo as i64,
                            active_branch,
                            now,
                            id
                        ],
                    )
                    .map_err(|e| format!("Failed to update project: {e}"))?;
                    id
                }
                None => {
                    let id = Uuid::new_v4().to_string();
                    tx.execute(
                        "INSERT INTO projects (
                            id, name, local_path, remote_url, provider,
                            is_git_repo, active_branch, status, is_active,
                            ast_symbol_count, last_opened_at, created_at
                        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'ready', 1, 0, ?8, ?8)",
                        params![
                            id,
                            name,
                            local_path,
                            remote_url,
                            provider,
                            is_git_repo as i64,
                            active_branch,
                            now
                        ],
                    )
                    .map_err(|e| format!("Failed to insert project: {e}"))?;
                    id
                }
            };

            let record = Self::query_project_by_id(&tx, &project_id)?;
            tx.commit()
                .map_err(|e| format!("Failed to commit project upsert: {e}"))?;
            Ok(record)
        })
    }

    fn map_project_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<ProjectRecord> {
        Ok(ProjectRecord {
            id: row.get(0)?,
            name: row.get(1)?,
            local_path: row.get(2)?,
            remote_url: row.get(3)?,
            provider: row.get(4)?,
            is_git_repo: row.get::<_, i64>(5)? != 0,
            active_branch: row.get(6)?,
            status: row.get(7)?,
            is_active: row.get::<_, i64>(8)? != 0,
            ast_symbol_count: row.get(9)?,
            last_opened_at: row.get(10)?,
            created_at: row.get(11)?,
        })
    }

    fn query_project_by_id(conn: &Connection, project_id: &str) -> Result<ProjectRecord, String> {
        conn.query_row(
            "SELECT id, name, local_path, remote_url, provider, is_git_repo,
                    active_branch, status, is_active, ast_symbol_count,
                    last_opened_at, created_at
             FROM projects WHERE id = ?1",
            params![project_id],
            Self::map_project_row,
        )
        .map_err(|e| format!("Project not found ({project_id}): {e}"))
    }

    pub fn list_recent_projects(&self, verify_paths: bool) -> Result<Vec<ProjectRecord>, String> {
        self.with_conn(|conn| {
            let mut stmt = conn
                .prepare(
                    "SELECT id, name, local_path, remote_url, provider, is_git_repo,
                            active_branch, status, is_active, ast_symbol_count,
                            last_opened_at, created_at
                     FROM projects
                     ORDER BY is_active DESC, last_opened_at DESC",
                )
                .map_err(|e| format!("Failed to prepare recent projects query: {e}"))?;

            let rows = stmt
                .query_map([], Self::map_project_row)
                .map_err(|e| format!("Failed to execute recent projects query: {e}"))?;

            let mut results = Vec::new();
            for row in rows {
                let mut project = row.map_err(|e| format!("Failed to read project row: {e}"))?;
                if verify_paths && project.status != "cloning" {
                    let exists = Path::new(&project.local_path).is_dir();
                    if !exists && project.status != "missing" {
                        let _ = conn.execute(
                            "UPDATE projects SET status = 'missing' WHERE id = ?1",
                            params![project.id],
                        );
                        project.status = "missing".to_string();
                    } else if exists && project.status == "missing" {
                        let _ = conn.execute(
                            "UPDATE projects SET status = 'ready' WHERE id = ?1",
                            params![project.id],
                        );
                        project.status = "ready".to_string();
                    }
                }
                results.push(project);
            }
            Ok(results)
        })
    }

    pub fn set_active_project(&self, project_id: &str) -> Result<ProjectRecord, String> {
        let now = current_time_ms();
        self.with_conn(|conn| {
            let tx = conn
                .transaction()
                .map_err(|e| format!("Failed to start transaction: {e}"))?;

            tx.execute("UPDATE projects SET is_active = 0 WHERE is_active = 1", [])
                .map_err(|e| format!("Failed to deactivate current project: {e}"))?;

            let affected = tx
                .execute(
                    "UPDATE projects SET is_active = 1, last_opened_at = ?1 WHERE id = ?2",
                    params![now, project_id],
                )
                .map_err(|e| format!("Failed to activate project: {e}"))?;

            if affected == 0 {
                return Err(format!("Project not found: {project_id}"));
            }

            let record = Self::query_project_by_id(&tx, project_id)?;
            tx.commit()
                .map_err(|e| format!("Failed to commit project activation: {e}"))?;
            Ok(record)
        })
    }

    pub fn remove_project(&self, project_id: &str) -> Result<(), String> {
        self.with_conn(|conn| {
            conn.execute("DELETE FROM projects WHERE id = ?1", params![project_id])
                .map_err(|e| format!("Failed to delete project: {e}"))?;
            Ok(())
        })
    }

    pub fn record_activity(
        &self,
        project_id: Option<&str>,
        event_type: &str,
        title: &str,
        subtitle: Option<&str>,
        tone: &str,
    ) -> Result<ActivityRecord, String> {
        let id = Uuid::new_v4().to_string();
        let now = current_time_ms();
        self.with_conn(|conn| {
            conn.execute(
                "INSERT INTO activities (id, project_id, event_type, title, subtitle, tone, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![id, project_id, event_type, title, subtitle, tone, now],
            )
            .map_err(|e| format!("Failed to insert activity: {e}"))?;

            Ok(ActivityRecord {
                id,
                project_id: project_id.map(str::to_string),
                event_type: event_type.to_string(),
                title: title.to_string(),
                subtitle: subtitle.map(str::to_string),
                tone: tone.to_string(),
                created_at: now,
            })
        })
    }

    pub fn list_recent_activities(&self, limit: i64) -> Result<Vec<ActivityRecord>, String> {
        self.with_conn(|conn| {
            let mut stmt = conn
                .prepare(
                    "SELECT id, project_id, event_type, title, subtitle, tone, created_at
                     FROM activities
                     ORDER BY created_at DESC
                     LIMIT ?1",
                )
                .map_err(|e| format!("Failed to prepare activities query: {e}"))?;

            let rows = stmt
                .query_map(params![limit.max(1)], |row| {
                    Ok(ActivityRecord {
                        id: row.get(0)?,
                        project_id: row.get(1)?,
                        event_type: row.get(2)?,
                        title: row.get(3)?,
                        subtitle: row.get(4)?,
                        tone: row.get(5)?,
                        created_at: row.get(6)?,
                    })
                })
                .map_err(|e| format!("Failed to query activities: {e}"))?;

            let mut list = Vec::new();
            for row in rows {
                list.push(row.map_err(|e| format!("Failed to read activity row: {e}"))?);
            }
            Ok(list)
        })
    }

    pub fn upsert_contribution_profile(
        &self,
        project_id: &str,
        policy_tier: &str,
        allow_ai_commit_text: bool,
        allow_ai_pr_text: bool,
        source_path: Option<&str>,
        rules_json: &str,
    ) -> Result<ContributionProfileRecord, String> {
        let now = current_time_ms();
        self.with_conn(|conn| {
            let existing_id: Option<String> = conn
                .query_row(
                    "SELECT id FROM contribution_profiles WHERE project_id = ?1",
                    params![project_id],
                    |row| row.get(0),
                )
                .optional()
                .map_err(|e| format!("Failed to query contribution profile: {e}"))?;

            let id = existing_id.unwrap_or_else(|| Uuid::new_v4().to_string());
            conn.execute(
                "INSERT INTO contribution_profiles (
                    id, project_id, policy_tier, allow_ai_commit_text,
                    allow_ai_pr_text, source_path, rules_json, updated_at
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
                ON CONFLICT(project_id) DO UPDATE SET
                    policy_tier = excluded.policy_tier,
                    allow_ai_commit_text = excluded.allow_ai_commit_text,
                    allow_ai_pr_text = excluded.allow_ai_pr_text,
                    source_path = excluded.source_path,
                    rules_json = excluded.rules_json,
                    updated_at = excluded.updated_at",
                params![
                    id,
                    project_id,
                    policy_tier,
                    allow_ai_commit_text as i64,
                    allow_ai_pr_text as i64,
                    source_path,
                    rules_json,
                    now
                ],
            )
            .map_err(|e| format!("Failed to upsert contribution profile: {e}"))?;

            Ok(ContributionProfileRecord {
                id,
                project_id: project_id.to_string(),
                policy_tier: policy_tier.to_string(),
                allow_ai_commit_text,
                allow_ai_pr_text,
                source_path: source_path.map(str::to_string),
                rules_json: rules_json.to_string(),
                updated_at: now,
            })
        })
    }

    pub fn get_contribution_profile(
        &self,
        project_id: &str,
    ) -> Result<Option<ContributionProfileRecord>, String> {
        self.with_conn(|conn| {
            conn.query_row(
                "SELECT id, project_id, policy_tier, allow_ai_commit_text,
                        allow_ai_pr_text, source_path, rules_json, updated_at
                 FROM contribution_profiles WHERE project_id = ?1",
                params![project_id],
                |row| {
                    Ok(ContributionProfileRecord {
                        id: row.get(0)?,
                        project_id: row.get(1)?,
                        policy_tier: row.get(2)?,
                        allow_ai_commit_text: row.get::<_, i64>(3)? != 0,
                        allow_ai_pr_text: row.get::<_, i64>(4)? != 0,
                        source_path: row.get(5)?,
                        rules_json: row.get(6)?,
                        updated_at: row.get(7)?,
                    })
                },
            )
            .optional()
            .map_err(|e| format!("Failed to load contribution profile: {e}"))
        })
    }

    pub fn save_git_account(&self, account: GitAccountRecord) -> Result<GitAccountRecord, String> {
        self.with_conn(|conn| {
            let tx = conn
                .transaction()
                .map_err(|e| format!("Failed to start git account tx: {e}"))?;

            if account.is_default {
                tx.execute("UPDATE git_accounts SET is_default = 0", [])
                    .map_err(|e| format!("Failed to clear default git account: {e}"))?;
            }

            let id = if account.id.is_empty() {
                Uuid::new_v4().to_string()
            } else {
                account.id.clone()
            };

            tx.execute(
                "INSERT INTO git_accounts (
                    id, provider, instance_url, username, display_name, email,
                    avatar_url, auth_method, scopes_json, secret_ref, is_default, connected_at
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
                ON CONFLICT(provider, instance_url, username) DO UPDATE SET
                    display_name = excluded.display_name,
                    email = excluded.email,
                    avatar_url = excluded.avatar_url,
                    auth_method = excluded.auth_method,
                    scopes_json = excluded.scopes_json,
                    secret_ref = excluded.secret_ref,
                    is_default = excluded.is_default,
                    connected_at = excluded.connected_at",
                params![
                    id,
                    account.provider,
                    account.instance_url,
                    account.username,
                    account.display_name,
                    account.email,
                    account.avatar_url,
                    account.auth_method,
                    account.scopes_json,
                    account.secret_ref,
                    account.is_default as i64,
                    account.connected_at
                ],
            )
            .map_err(|e| format!("Failed to save git account: {e}"))?;

            tx.commit()
                .map_err(|e| format!("Failed to commit git account: {e}"))?;

            Ok(GitAccountRecord { id, ..account })
        })
    }

    pub fn list_git_accounts(&self) -> Result<Vec<GitAccountRecord>, String> {
        self.with_conn(|conn| {
            let mut stmt = conn
                .prepare(
                    "SELECT id, provider, instance_url, username, display_name, email,
                            avatar_url, auth_method, scopes_json, secret_ref, is_default, connected_at
                     FROM git_accounts
                     ORDER BY is_default DESC, connected_at DESC",
                )
                .map_err(|e| format!("Failed to prepare git accounts query: {e}"))?;

            let rows = stmt
                .query_map([], |row| {
                    Ok(GitAccountRecord {
                        id: row.get(0)?,
                        provider: row.get(1)?,
                        instance_url: row.get(2)?,
                        username: row.get(3)?,
                        display_name: row.get(4)?,
                        email: row.get(5)?,
                        avatar_url: row.get(6)?,
                        auth_method: row.get(7)?,
                        scopes_json: row.get(8)?,
                        secret_ref: row.get(9)?,
                        is_default: row.get::<_, i64>(10)? != 0,
                        connected_at: row.get(11)?,
                    })
                })
                .map_err(|e| format!("Failed to query git accounts: {e}"))?;

            let mut out = Vec::new();
            for row in rows {
                out.push(row.map_err(|e| format!("Failed to read git account row: {e}"))?);
            }
            Ok(out)
        })
    }

    pub fn save_llm_provider(
        &self,
        provider_rec: LlmProviderRecord,
    ) -> Result<LlmProviderRecord, String> {
        self.with_conn(|conn| {
            let tx = conn
                .transaction()
                .map_err(|e| format!("Failed to start llm provider tx: {e}"))?;

            if provider_rec.is_default {
                tx.execute("UPDATE llm_providers SET is_default = 0", [])
                    .map_err(|e| format!("Failed to clear default llm provider: {e}"))?;
            }

            let id = if provider_rec.id.is_empty() {
                Uuid::new_v4().to_string()
            } else {
                provider_rec.id.clone()
            };

            tx.execute(
                "INSERT INTO llm_providers (
                    id, provider, endpoint_url, selected_model, explanation_model,
                    voice_partner_mode, voice_supported, secret_ref, is_default, last_verified_at
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
                ON CONFLICT(provider, endpoint_url) DO UPDATE SET
                    selected_model = excluded.selected_model,
                    explanation_model = excluded.explanation_model,
                    voice_partner_mode = excluded.voice_partner_mode,
                    voice_supported = excluded.voice_supported,
                    secret_ref = excluded.secret_ref,
                    is_default = excluded.is_default,
                    last_verified_at = excluded.last_verified_at",
                params![
                    id,
                    provider_rec.provider,
                    provider_rec.endpoint_url,
                    provider_rec.selected_model,
                    provider_rec.explanation_model,
                    provider_rec.voice_partner_mode,
                    provider_rec.voice_supported as i64,
                    provider_rec.secret_ref,
                    provider_rec.is_default as i64,
                    provider_rec.last_verified_at
                ],
            )
            .map_err(|e| format!("Failed to save llm provider: {e}"))?;

            tx.commit()
                .map_err(|e| format!("Failed to commit llm provider: {e}"))?;

            Ok(LlmProviderRecord { id, ..provider_rec })
        })
    }

    pub fn list_llm_providers(&self) -> Result<Vec<LlmProviderRecord>, String> {
        self.with_conn(|conn| {
            let mut stmt = conn
                .prepare(
                    "SELECT id, provider, endpoint_url, selected_model, explanation_model,
                            voice_partner_mode, voice_supported, secret_ref, is_default, last_verified_at
                     FROM llm_providers
                     ORDER BY is_default DESC, last_verified_at DESC",
                )
                .map_err(|e| format!("Failed to prepare llm providers query: {e}"))?;

            let rows = stmt
                .query_map([], |row| {
                    Ok(LlmProviderRecord {
                        id: row.get(0)?,
                        provider: row.get(1)?,
                        endpoint_url: row.get(2)?,
                        selected_model: row.get(3)?,
                        explanation_model: row.get(4)?,
                        voice_partner_mode: row.get(5)?,
                        voice_supported: row.get::<_, i64>(6)? != 0,
                        secret_ref: row.get(7)?,
                        is_default: row.get::<_, i64>(8)? != 0,
                        last_verified_at: row.get(9)?,
                    })
                })
                .map_err(|e| format!("Failed to query llm providers: {e}"))?;

            let mut out = Vec::new();
            for row in rows {
                out.push(row.map_err(|e| format!("Failed to read llm provider row: {e}"))?);
            }
            Ok(out)
        })
    }

    pub fn save_workspace_layout(&self, layout: WorkspaceLayoutRecord) -> Result<(), String> {
        self.with_conn(|conn| {
            conn.execute(
                "INSERT INTO workspace_layout (
                    project_id, active_sidebar_tab, sidebar_open, ai_panel_open,
                    bottom_panel_open, active_bottom_tab, active_chat_session_id,
                    sidebar_width_px, ai_panel_width_px, bottom_panel_height_px, updated_at
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
                ON CONFLICT(project_id) DO UPDATE SET
                    active_sidebar_tab = excluded.active_sidebar_tab,
                    sidebar_open = excluded.sidebar_open,
                    ai_panel_open = excluded.ai_panel_open,
                    bottom_panel_open = excluded.bottom_panel_open,
                    active_bottom_tab = excluded.active_bottom_tab,
                    active_chat_session_id = excluded.active_chat_session_id,
                    sidebar_width_px = COALESCE(excluded.sidebar_width_px, workspace_layout.sidebar_width_px),
                    ai_panel_width_px = COALESCE(excluded.ai_panel_width_px, workspace_layout.ai_panel_width_px),
                    bottom_panel_height_px = COALESCE(excluded.bottom_panel_height_px, workspace_layout.bottom_panel_height_px),
                    updated_at = excluded.updated_at",
                params![
                    layout.project_id,
                    layout.active_sidebar_tab,
                    layout.sidebar_open as i64,
                    layout.ai_panel_open as i64,
                    layout.bottom_panel_open as i64,
                    layout.active_bottom_tab,
                    layout.active_chat_session_id,
                    layout.sidebar_width_px,
                    layout.ai_panel_width_px,
                    layout.bottom_panel_height_px,
                    current_time_ms()
                ],
            )
            .map_err(|e| format!("Failed to save workspace layout: {e}"))?;
            Ok(())
        })
    }

    pub fn get_workspace_layout(
        &self,
        project_id: &str,
    ) -> Result<Option<WorkspaceLayoutRecord>, String> {
        self.with_conn(|conn| {
            conn.query_row(
                "SELECT project_id, active_sidebar_tab, sidebar_open, ai_panel_open,
                        bottom_panel_open, active_bottom_tab, active_chat_session_id,
                        sidebar_width_px, ai_panel_width_px, bottom_panel_height_px, updated_at
                 FROM workspace_layout WHERE project_id = ?1",
                params![project_id],
                |row| {
                    Ok(WorkspaceLayoutRecord {
                        project_id: row.get(0)?,
                        active_sidebar_tab: row.get(1)?,
                        sidebar_open: row.get::<_, i64>(2)? != 0,
                        ai_panel_open: row.get::<_, i64>(3)? != 0,
                        bottom_panel_open: row.get::<_, i64>(4)? != 0,
                        active_bottom_tab: row.get(5)?,
                        active_chat_session_id: row.get(6)?,
                        sidebar_width_px: row.get(7)?,
                        ai_panel_width_px: row.get(8)?,
                        bottom_panel_height_px: row.get(9)?,
                        updated_at: row.get(10)?,
                    })
                },
            )
            .optional()
            .map_err(|e| format!("Failed to get workspace layout: {e}"))
        })
    }

    pub fn upsert_open_tab(
        &self,
        project_id: &str,
        relative_path: &str,
        is_active: bool,
        cursor_line: i64,
        cursor_col: i64,
        scroll_top: i64,
    ) -> Result<Vec<OpenTabRecord>, String> {
        self.with_conn(|conn| {
            let tx = conn
                .transaction()
                .map_err(|e| format!("Failed to start open tab tx: {e}"))?;

            if is_active {
                tx.execute(
                    "UPDATE open_tabs SET is_active = 0 WHERE project_id = ?1",
                    params![project_id],
                )
                .map_err(|e| format!("Failed to clear active tab: {e}"))?;
            }

            let next_order: i64 = tx
                .query_row(
                    "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM open_tabs WHERE project_id = ?1",
                    params![project_id],
                    |row| row.get(0),
                )
                .map_err(|e| format!("Failed to compute tab sort_order: {e}"))?;

            let id = Uuid::new_v4().to_string();
            tx.execute(
                "INSERT INTO open_tabs (
                    id, project_id, relative_path, is_active,
                    cursor_line, cursor_col, scroll_top, sort_order
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
                ON CONFLICT(project_id, relative_path) DO UPDATE SET
                    is_active = excluded.is_active,
                    cursor_line = excluded.cursor_line,
                    cursor_col = excluded.cursor_col,
                    scroll_top = excluded.scroll_top",
                params![
                    id,
                    project_id,
                    relative_path,
                    is_active as i64,
                    cursor_line.max(1),
                    cursor_col.max(1),
                    scroll_top.max(0),
                    next_order
                ],
            )
            .map_err(|e| format!("Failed to upsert open tab: {e}"))?;

            tx.commit()
                .map_err(|e| format!("Failed to commit open tab: {e}"))?;

            Ok(())
        })?;
        self.list_open_tabs(project_id)
    }

    pub fn close_open_tab(
        &self,
        project_id: &str,
        relative_path: &str,
    ) -> Result<Vec<OpenTabRecord>, String> {
        self.with_conn(|conn| {
            conn.execute(
                "DELETE FROM open_tabs WHERE project_id = ?1 AND relative_path = ?2",
                params![project_id, relative_path],
            )
            .map_err(|e| format!("Failed to close tab: {e}"))?;
            Ok(())
        })?;
        self.list_open_tabs(project_id)
    }

    pub fn list_open_tabs(&self, project_id: &str) -> Result<Vec<OpenTabRecord>, String> {
        self.with_conn(|conn| {
            let mut stmt = conn
                .prepare(
                    "SELECT id, project_id, relative_path, is_active,
                            cursor_line, cursor_col, scroll_top, sort_order
                     FROM open_tabs
                     WHERE project_id = ?1
                     ORDER BY sort_order ASC",
                )
                .map_err(|e| format!("Failed to prepare open_tabs query: {e}"))?;

            let rows = stmt
                .query_map(params![project_id], |row| {
                    Ok(OpenTabRecord {
                        id: row.get(0)?,
                        project_id: row.get(1)?,
                        relative_path: row.get(2)?,
                        is_active: row.get::<_, i64>(3)? != 0,
                        cursor_line: row.get(4)?,
                        cursor_col: row.get(5)?,
                        scroll_top: row.get(6)?,
                        sort_order: row.get(7)?,
                    })
                })
                .map_err(|e| format!("Failed to query open_tabs: {e}"))?;

            let mut out = Vec::new();
            for row in rows {
                out.push(row.map_err(|e| format!("Failed to read open_tab row: {e}"))?);
            }
            Ok(out)
        })
    }

    pub fn create_chat_session(
        &self,
        project_id: &str,
        title: &str,
        mode: &str,
        linked_file: Option<&str>,
        linked_start_line: Option<i64>,
        linked_end_line: Option<i64>,
    ) -> Result<ChatSessionRecord, String> {
        let id = Uuid::new_v4().to_string();
        let now = current_time_ms();
        self.with_conn(|conn| {
            conn.execute(
                "INSERT INTO chat_sessions (
                    id, project_id, title, mode, linked_file,
                    linked_start_line, linked_end_line, created_at, updated_at
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)",
                params![
                    id,
                    project_id,
                    title,
                    mode,
                    linked_file,
                    linked_start_line,
                    linked_end_line,
                    now
                ],
            )
            .map_err(|e| format!("Failed to create chat session: {e}"))?;

            Ok(ChatSessionRecord {
                id,
                project_id: project_id.to_string(),
                title: title.to_string(),
                mode: mode.to_string(),
                linked_file: linked_file.map(str::to_string),
                linked_start_line,
                linked_end_line,
                created_at: now,
                updated_at: now,
            })
        })
    }

    pub fn list_chat_sessions(&self, project_id: &str) -> Result<Vec<ChatSessionRecord>, String> {
        self.with_conn(|conn| {
            let mut stmt = conn
                .prepare(
                    "SELECT id, project_id, title, mode, linked_file,
                            linked_start_line, linked_end_line, created_at, updated_at
                     FROM chat_sessions
                     WHERE project_id = ?1
                     ORDER BY updated_at DESC",
                )
                .map_err(|e| format!("Failed to prepare chat_sessions query: {e}"))?;

            let rows = stmt
                .query_map(params![project_id], |row| {
                    Ok(ChatSessionRecord {
                        id: row.get(0)?,
                        project_id: row.get(1)?,
                        title: row.get(2)?,
                        mode: row.get(3)?,
                        linked_file: row.get(4)?,
                        linked_start_line: row.get(5)?,
                        linked_end_line: row.get(6)?,
                        created_at: row.get(7)?,
                        updated_at: row.get(8)?,
                    })
                })
                .map_err(|e| format!("Failed to query chat_sessions: {e}"))?;

            let mut out = Vec::new();
            for row in rows {
                out.push(row.map_err(|e| format!("Failed to read chat_session row: {e}"))?);
            }
            Ok(out)
        })
    }

    pub fn append_chat_message(
        &self,
        session_id: &str,
        role: &str,
        persona_mode: &str,
        model_used: Option<&str>,
        content: &str,
        actions_json: &str,
        contexts: Vec<ChatContextItem>,
    ) -> Result<ChatMessageRecord, String> {
        let msg_id = Uuid::new_v4().to_string();
        let now = current_time_ms();
        self.with_conn(|conn| {
            let tx = conn
                .transaction()
                .map_err(|e| format!("Failed to start chat message tx: {e}"))?;

            tx.execute(
                "INSERT INTO chat_messages (
                    id, session_id, role, persona_mode, model_used, content, actions_json, created_at
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![
                    msg_id,
                    session_id,
                    role,
                    persona_mode,
                    model_used,
                    content,
                    actions_json,
                    now
                ],
            )
            .map_err(|e| format!("Failed to insert chat message: {e}"))?;

            let mut stored_contexts = Vec::with_capacity(contexts.len());
            for ctx in contexts {
                let ctx_id = Uuid::new_v4().to_string();
                tx.execute(
                    "INSERT INTO chat_message_contexts (
                        id, message_id, context_kind, relative_path, start_line, end_line, label
                    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                    params![
                        ctx_id,
                        msg_id,
                        ctx.context_kind,
                        ctx.relative_path,
                        ctx.start_line,
                        ctx.end_line,
                        ctx.label
                    ],
                )
                .map_err(|e| format!("Failed to insert chat message context: {e}"))?;

                stored_contexts.push(ChatContextItem {
                    id: Some(ctx_id),
                    ..ctx
                });
            }

            tx.execute(
                "UPDATE chat_sessions SET updated_at = ?1 WHERE id = ?2",
                params![now, session_id],
            )
            .map_err(|e| format!("Failed to update chat_sessions.updated_at: {e}"))?;

            tx.commit()
                .map_err(|e| format!("Failed to commit chat message: {e}"))?;

            Ok(ChatMessageRecord {
                id: msg_id,
                session_id: session_id.to_string(),
                role: role.to_string(),
                persona_mode: persona_mode.to_string(),
                model_used: model_used.map(str::to_string),
                content: content.to_string(),
                actions_json: actions_json.to_string(),
                contexts: stored_contexts,
                created_at: now,
            })
        })
    }

    pub fn list_chat_messages(&self, session_id: &str) -> Result<Vec<ChatMessageRecord>, String> {
        self.with_conn(|conn| {
            let mut stmt = conn
                .prepare(
                    "SELECT id, session_id, role, persona_mode, model_used, content, actions_json, created_at
                     FROM chat_messages
                     WHERE session_id = ?1
                     ORDER BY created_at ASC",
                )
                .map_err(|e| format!("Failed to prepare chat_messages query: {e}"))?;

            let msg_rows = stmt
                .query_map(params![session_id], |row| {
                    Ok(ChatMessageRecord {
                        id: row.get(0)?,
                        session_id: row.get(1)?,
                        role: row.get(2)?,
                        persona_mode: row.get(3)?,
                        model_used: row.get(4)?,
                        content: row.get(5)?,
                        actions_json: row.get(6)?,
                        contexts: Vec::new(),
                        created_at: row.get(7)?,
                    })
                })
                .map_err(|e| format!("Failed to query chat_messages: {e}"))?;

            let mut messages = Vec::new();
            for row in msg_rows {
                let mut msg = row.map_err(|e| format!("Failed to read chat_message row: {e}"))?;
                let mut ctx_stmt = conn
                    .prepare(
                        "SELECT id, context_kind, relative_path, start_line, end_line, label
                         FROM chat_message_contexts WHERE message_id = ?1",
                    )
                    .map_err(|e| format!("Failed to prepare chat contexts query: {e}"))?;

                let ctx_rows = ctx_stmt
                    .query_map(params![msg.id], |c_row| {
                        Ok(ChatContextItem {
                            id: Some(c_row.get(0)?),
                            context_kind: c_row.get(1)?,
                            relative_path: c_row.get(2)?,
                            start_line: c_row.get(3)?,
                            end_line: c_row.get(4)?,
                            label: c_row.get(5)?,
                        })
                    })
                    .map_err(|e| format!("Failed to query chat contexts: {e}"))?;

                for c in ctx_rows {
                    msg.contexts
                        .push(c.map_err(|e| format!("Failed to read chat context row: {e}"))?);
                }
                messages.push(msg);
            }

            Ok(messages)
        })
    }

    pub fn record_test_run(
        &self,
        project_id: &str,
        suite_name: &str,
        command: &str,
        status: &str,
        passed_count: i64,
        failed_count: i64,
        duration_ms: Option<i64>,
    ) -> Result<TestRunRecord, String> {
        let id = Uuid::new_v4().to_string();
        let now = current_time_ms();
        self.with_conn(|conn| {
            conn.execute(
                "INSERT INTO test_runs (
                    id, project_id, suite_name, command, status,
                    passed_count, failed_count, duration_ms, created_at
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                params![
                    id,
                    project_id,
                    suite_name,
                    command,
                    status,
                    passed_count.max(0),
                    failed_count.max(0),
                    duration_ms,
                    now
                ],
            )
            .map_err(|e| format!("Failed to record test run: {e}"))?;

            Ok(TestRunRecord {
                id,
                project_id: project_id.to_string(),
                suite_name: suite_name.to_string(),
                command: command.to_string(),
                status: status.to_string(),
                passed_count,
                failed_count,
                duration_ms,
                created_at: now,
            })
        })
    }

    pub fn list_test_runs(&self, project_id: &str) -> Result<Vec<TestRunRecord>, String> {
        self.with_conn(|conn| {
            let mut stmt = conn
                .prepare(
                    "SELECT id, project_id, suite_name, command, status,
                            passed_count, failed_count, duration_ms, created_at
                     FROM test_runs
                     WHERE project_id = ?1
                     ORDER BY created_at DESC
                     LIMIT 50",
                )
                .map_err(|e| format!("Failed to prepare test_runs query: {e}"))?;

            let rows = stmt
                .query_map(params![project_id], |row| {
                    Ok(TestRunRecord {
                        id: row.get(0)?,
                        project_id: row.get(1)?,
                        suite_name: row.get(2)?,
                        command: row.get(3)?,
                        status: row.get(4)?,
                        passed_count: row.get(5)?,
                        failed_count: row.get(6)?,
                        duration_ms: row.get(7)?,
                        created_at: row.get(8)?,
                    })
                })
                .map_err(|e| format!("Failed to query test_runs: {e}"))?;

            let mut out = Vec::new();
            for row in rows {
                out.push(row.map_err(|e| format!("Failed to read test_run row: {e}"))?);
            }
            Ok(out)
        })
    }

    pub fn delete_git_account(&self, account_id: &str) -> Result<Option<String>, String> {
        self.with_conn(|conn| {
            let secret_ref: Option<String> = conn
                .query_row(
                    "SELECT secret_ref FROM git_accounts WHERE id = ?1",
                    params![account_id],
                    |row| row.get(0),
                )
                .optional()
                .map_err(|e| format!("Failed to look up git account secret_ref: {e}"))?;

            conn.execute("DELETE FROM git_accounts WHERE id = ?1", params![account_id])
                .map_err(|e| format!("Failed to delete git account: {e}"))?;
            Ok(secret_ref)
        })
    }

    pub fn delete_llm_provider(&self, provider_id: &str) -> Result<Option<String>, String> {
        self.with_conn(|conn| {
            let secret_ref: Option<String> = conn
                .query_row(
                    "SELECT secret_ref FROM llm_providers WHERE id = ?1",
                    params![provider_id],
                    |row| row.get(0),
                )
                .optional()
                .map_err(|e| format!("Failed to look up llm provider secret_ref: {e}"))?
                .flatten();

            conn.execute("DELETE FROM llm_providers WHERE id = ?1", params![provider_id])
                .map_err(|e| format!("Failed to delete llm provider: {e}"))?;
            Ok(secret_ref)
        })
    }

    pub fn get_app_preferences(&self) -> Result<AppPreferencesRecord, String> {
        self.with_conn(|conn| {
            let row = conn
                .query_row(
                    "SELECT theme, editor_font_size, interface_density, partner_default_mode,
                            voice_guidance_enabled, mic_off_by_default, audio_input_device,
                            audio_output_device, push_to_talk_shortcut, keybindings_json, updated_at
                     FROM app_preferences WHERE id = 1",
                    [],
                    |row| {
                        Ok(AppPreferencesRecord {
                            theme: row.get(0)?,
                            editor_font_size: row.get(1)?,
                            interface_density: row.get(2)?,
                            partner_default_mode: row.get(3)?,
                            voice_guidance_enabled: row.get::<_, i64>(4)? != 0,
                            mic_off_by_default: row.get::<_, i64>(5)? != 0,
                            audio_input_device: row.get(6)?,
                            audio_output_device: row.get(7)?,
                            push_to_talk_shortcut: row.get(8)?,
                            keybindings_json: row.get(9)?,
                            updated_at: row.get(10)?,
                        })
                    },
                )
                .optional()
                .map_err(|e| format!("Failed to read app_preferences: {e}"))?;

            Ok(row.unwrap_or_else(|| AppPreferencesRecord {
                theme: "dark".to_string(),
                editor_font_size: 13,
                interface_density: "comfortable".to_string(),
                partner_default_mode: "teach".to_string(),
                voice_guidance_enabled: true,
                mic_off_by_default: true,
                audio_input_device: "System microphone".to_string(),
                audio_output_device: "System speakers".to_string(),
                push_to_talk_shortcut: "Hold Space".to_string(),
                keybindings_json: "{}".to_string(),
                updated_at: current_time_ms(),
            }))
        })
    }

    pub fn save_app_preferences(
        &self,
        prefs: AppPreferencesRecord,
    ) -> Result<AppPreferencesRecord, String> {
        let now = current_time_ms();
        self.with_conn(|conn| {
            conn.execute(
                "INSERT INTO app_preferences (
                    id, theme, editor_font_size, interface_density, partner_default_mode,
                    voice_guidance_enabled, mic_off_by_default, audio_input_device,
                    audio_output_device, push_to_talk_shortcut, keybindings_json, updated_at
                ) VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
                ON CONFLICT(id) DO UPDATE SET
                    theme = excluded.theme,
                    editor_font_size = excluded.editor_font_size,
                    interface_density = excluded.interface_density,
                    partner_default_mode = excluded.partner_default_mode,
                    voice_guidance_enabled = excluded.voice_guidance_enabled,
                    mic_off_by_default = excluded.mic_off_by_default,
                    audio_input_device = excluded.audio_input_device,
                    audio_output_device = excluded.audio_output_device,
                    push_to_talk_shortcut = excluded.push_to_talk_shortcut,
                    keybindings_json = excluded.keybindings_json,
                    updated_at = excluded.updated_at",
                params![
                    prefs.theme,
                    prefs.editor_font_size.clamp(10, 28),
                    prefs.interface_density,
                    prefs.partner_default_mode,
                    prefs.voice_guidance_enabled as i64,
                    prefs.mic_off_by_default as i64,
                    prefs.audio_input_device,
                    prefs.audio_output_device,
                    prefs.push_to_talk_shortcut,
                    prefs.keybindings_json,
                    now
                ],
            )
            .map_err(|e| format!("Failed to save app_preferences: {e}"))?;

            Ok(AppPreferencesRecord {
                updated_at: now,
                ..prefs
            })
        })
    }

    pub fn get_local_data_stats(&self) -> Result<LocalDataStatsRecord, String> {
        self.with_conn(|conn| {
            let count_table = |sql: &str| -> Result<i64, String> {
                conn.query_row(sql, [], |r| r.get(0))
                    .map_err(|e| format!("Failed counting records: {e}"))
            };
            Ok(LocalDataStatsRecord {
                project_count: count_table("SELECT COUNT(*) FROM projects")?,
                activity_count: count_table("SELECT COUNT(*) FROM activities")?,
                indexed_file_count: count_table("SELECT COUNT(*) FROM indexed_files")?,
                indexed_symbol_count: count_table("SELECT COUNT(*) FROM indexed_symbols")?,
                chat_session_count: count_table("SELECT COUNT(*) FROM chat_sessions")?,
                chat_message_count: count_table("SELECT COUNT(*) FROM chat_messages")?,
            })
        })
    }

    pub fn get_contributor_signal_counts(&self) -> Result<(i64, i64, i64, i64), String> {
        self.with_conn(|conn| {
            let count_table = |sql: &str| -> Result<i64, String> {
                conn.query_row(sql, [], |r| r.get(0))
                    .map_err(|e| format!("Failed counting progression signals: {e}"))
            };
            Ok((
                count_table("SELECT COUNT(*) FROM projects")?,
                count_table("SELECT COUNT(*) FROM chat_messages WHERE role = 'user'")?,
                count_table("SELECT COUNT(*) FROM test_runs WHERE status = 'passed'")?,
                count_table("SELECT COUNT(*) FROM activities WHERE event_type = 'commit_reviewed'")?,
            ))
        })
    }

    pub fn clear_local_history(&self) -> Result<(), String> {
        self.with_conn(|conn| {
            let tx = conn
                .transaction()
                .map_err(|e| format!("Failed to start clear_local_history tx: {e}"))?;
            tx.execute("DELETE FROM activities", [])
                .map_err(|e| format!("Failed clearing activities: {e}"))?;
            tx.execute("DELETE FROM chat_sessions", [])
                .map_err(|e| format!("Failed clearing chat sessions: {e}"))?;
            tx.execute("DELETE FROM indexed_files", [])
                .map_err(|e| format!("Failed clearing indexed files: {e}"))?;
            tx.execute("DELETE FROM test_runs", [])
                .map_err(|e| format!("Failed clearing test runs: {e}"))?;
            tx.execute("DELETE FROM open_tabs", [])
                .map_err(|e| format!("Failed clearing open tabs: {e}"))?;
            tx.execute("UPDATE projects SET ast_symbol_count = 0", [])
                .map_err(|e| format!("Failed resetting project symbol count: {e}"))?;
            tx.commit()
                .map_err(|e| format!("Failed committing clear_local_history: {e}"))?;
            Ok(())
        })
    }

    pub fn save_mcp_server(
        &self,
        name: &str,
        transport: &str,
        command_or_url: &str,
        args_json: &str,
    ) -> Result<McpServerRecord, String> {
        let now = current_time_ms();
        let trimmed_name = name.trim();
        if trimmed_name.is_empty() {
            return Err("MCP server name is required.".to_string());
        }
        self.with_conn(|conn| {
            let existing_id: Option<String> = conn
                .query_row(
                    "SELECT id FROM mcp_servers WHERE name = ?1",
                    params![trimmed_name],
                    |row| row.get(0),
                )
                .optional()
                .map_err(|e| format!("Failed querying mcp_servers: {e}"))?;

            let id = existing_id.unwrap_or_else(|| Uuid::new_v4().to_string());
            conn.execute(
                "INSERT INTO mcp_servers (
                    id, name, transport, command_or_url, args_json, enabled, created_at
                ) VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6)
                ON CONFLICT(name) DO UPDATE SET
                    transport = excluded.transport,
                    command_or_url = excluded.command_or_url,
                    args_json = excluded.args_json",
                params![id, trimmed_name, transport, command_or_url.trim(), args_json, now],
            )
            .map_err(|e| format!("Failed saving MCP server: {e}"))?;

            conn.query_row(
                "SELECT id, name, transport, command_or_url, args_json, enabled, created_at
                 FROM mcp_servers WHERE id = ?1",
                params![id],
                |row| {
                    Ok(McpServerRecord {
                        id: row.get(0)?,
                        name: row.get(1)?,
                        transport: row.get(2)?,
                        command_or_url: row.get(3)?,
                        args_json: row.get(4)?,
                        enabled: row.get::<_, i64>(5)? != 0,
                        created_at: row.get(6)?,
                    })
                },
            )
            .map_err(|e| format!("Failed reading saved MCP server: {e}"))
        })
    }

    pub fn list_mcp_servers(&self) -> Result<Vec<McpServerRecord>, String> {
        self.with_conn(|conn| {
            let mut stmt = conn
                .prepare(
                    "SELECT id, name, transport, command_or_url, args_json, enabled, created_at
                     FROM mcp_servers ORDER BY created_at DESC",
                )
                .map_err(|e| format!("Failed preparing mcp_servers query: {e}"))?;
            let rows = stmt
                .query_map([], |row| {
                    Ok(McpServerRecord {
                        id: row.get(0)?,
                        name: row.get(1)?,
                        transport: row.get(2)?,
                        command_or_url: row.get(3)?,
                        args_json: row.get(4)?,
                        enabled: row.get::<_, i64>(5)? != 0,
                        created_at: row.get(6)?,
                    })
                })
                .map_err(|e| format!("Failed listing mcp_servers: {e}"))?;
            let mut out = Vec::new();
            for row in rows {
                out.push(row.map_err(|e| format!("Failed reading mcp_server row: {e}"))?);
            }
            Ok(out)
        })
    }

    pub fn toggle_mcp_server(&self, id: &str, enabled: bool) -> Result<(), String> {
        self.with_conn(|conn| {
            conn.execute(
                "UPDATE mcp_servers SET enabled = ?1 WHERE id = ?2",
                params![enabled as i64, id],
            )
            .map_err(|e| format!("Failed toggling MCP server: {e}"))?;
            Ok(())
        })
    }

    pub fn delete_mcp_server(&self, id: &str) -> Result<(), String> {
        self.with_conn(|conn| {
            conn.execute("DELETE FROM mcp_servers WHERE id = ?1", params![id])
                .map_err(|e| format!("Failed deleting MCP server: {e}"))?;
            Ok(())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enforces_single_active_project_invariant() {
        let db = Database::open_in_memory().expect("in-memory DB");
        let p1 = db
            .upsert_project("repo-one", "/tmp/repo-one", None, Some("local"), false, None)
            .expect("insert p1");
        assert!(p1.is_active);

        let p2 = db
            .upsert_project("repo-two", "/tmp/repo-two", None, Some("github"), true, Some("main"))
            .expect("insert p2");
        assert!(p2.is_active);

        let all = db.list_recent_projects(false).expect("list");
        let active_count = all.iter().filter(|p| p.is_active).count();
        assert_eq!(active_count, 1);
        assert_eq!(all.iter().find(|p| p.is_active).unwrap().id, p2.id);

        db.set_active_project(&p1.id).expect("switch active to p1");
        let all_after = db.list_recent_projects(false).expect("list after switch");
        assert_eq!(all_after.iter().filter(|p| p.is_active).count(), 1);
        assert_eq!(all_after.iter().find(|p| p.is_active).unwrap().id, p1.id);
    }

    #[test]
    fn enforces_foreign_key_cascade_deletes_children() {
        let db = Database::open_in_memory().expect("in-memory DB");
        let proj = db
            .upsert_project("bitcoin/bitcoin", "/tmp/bitcoin", None, Some("github"), true, Some("master"))
            .expect("upsert project");

        db.upsert_contribution_profile(&proj.id, "strict", false, false, Some("CONTRIBUTING.md"), "{}")
            .expect("profile");
        db.upsert_open_tab(&proj.id, "src/validation.cpp", true, 144, 1, 0)
            .expect("open tab");
        let session = db
            .create_chat_session(&proj.id, "Fee estimation", "teach", Some("src/validation.cpp"), Some(144), Some(148))
            .expect("chat session");
        db.append_chat_message(
            &session.id,
            "user",
            "teach",
            Some("claude-sonnet"),
            "Explain this",
            "[]",
            vec![ChatContextItem {
                id: None,
                context_kind: "selection".into(),
                relative_path: Some("src/validation.cpp".into()),
                start_line: Some(144),
                end_line: Some(148),
                label: "validation.cpp:144-148".into(),
            }],
        )
        .expect("chat message");
        db.record_activity(Some(&proj.id), "project_opened", "Opened bitcoin/bitcoin", None, "neutral")
            .expect("activity");

        db.remove_project(&proj.id).expect("delete project");

        assert!(db.get_contribution_profile(&proj.id).unwrap().is_none());
        assert!(db.list_open_tabs(&proj.id).unwrap().is_empty());
        assert!(db.list_chat_sessions(&proj.id).unwrap().is_empty());
        assert!(db.list_chat_messages(&session.id).unwrap().is_empty());
        assert!(db.list_recent_activities(10).unwrap().is_empty());
    }

    #[test]
    fn enforces_domain_check_constraints() {
        let db = Database::open_in_memory().expect("in-memory DB");
        let proj = db
            .upsert_project("bankai", "/tmp/bankai", None, None, false, None)
            .expect("insert project");

        // Inverted line range must be rejected
        let bad_session = db.create_chat_session(
            &proj.id,
            "Bad range",
            "teach",
            Some("main.rs"),
            Some(50),
            Some(10),
        );
        assert!(bad_session.is_err());

        // Invalid policy_tier must be rejected
        let bad_profile = db.upsert_contribution_profile(&proj.id, "invalid_tier", false, false, None, "{}");
        assert!(bad_profile.is_err());

        // Invalid activity tone must be rejected
        let bad_activity = db.record_activity(Some(&proj.id), "project_opened", "Title", None, "purple");
        assert!(bad_activity.is_err());
    }

    #[test]
    fn persists_preferences_and_clears_local_history_safely() {
        let db = Database::open_in_memory().expect("db");
        let defaults = db.get_app_preferences().expect("defaults");
        assert_eq!(defaults.theme, "dark");
        assert_eq!(defaults.editor_font_size, 13);

        let updated = db
            .save_app_preferences(AppPreferencesRecord {
                theme: "light".into(),
                editor_font_size: 16,
                ..defaults
            })
            .expect("save prefs");
        assert_eq!(updated.theme, "light");
        assert_eq!(db.get_app_preferences().unwrap().editor_font_size, 16);

        let proj = db
            .upsert_project("bitcoin/bitcoin", "/tmp/btc", None, Some("github"), true, Some("master"))
            .expect("project");
        db.record_activity(Some(&proj.id), "project_opened", "Opened", None, "neutral")
            .expect("activity");
        let sess = db
            .create_chat_session(&proj.id, "Session", "teach", None, None, None)
            .expect("session");
        db.append_chat_message(&sess.id, "user", "teach", None, "Hi", "[]", vec![])
            .expect("msg");

        let stats_before = db.get_local_data_stats().expect("stats before");
        assert_eq!(stats_before.project_count, 1);
        assert_eq!(stats_before.activity_count, 1);
        assert_eq!(stats_before.chat_session_count, 1);

        db.clear_local_history().expect("clear history");
        let stats_after = db.get_local_data_stats().expect("stats after");
        // Repositories stay untouched, while indexes, chats, and activities clear cleanly
        assert_eq!(stats_after.project_count, 1);
        assert_eq!(stats_after.activity_count, 0);
        assert_eq!(stats_after.chat_session_count, 0);
        assert_eq!(stats_after.chat_message_count, 0);
    }

    #[test]
    fn permits_and_migrates_gemini_llm_provider_constraint() {
        let db = Database::open_in_memory().expect("in-memory db");
        let saved = db
            .save_llm_provider(LlmProviderRecord {
                id: String::new(),
                provider: "gemini".to_string(),
                endpoint_url: "https://generativelanguage.googleapis.com/v1beta".to_string(),
                selected_model: "gemini-2.5-flash".to_string(),
                explanation_model: "Gemini 2.5 Flash".to_string(),
                voice_partner_mode: "Piper / Speech bridge".to_string(),
                voice_supported: false,
                secret_ref: Some("vault:llm:gemini".to_string()),
                is_default: true,
                last_verified_at: current_time_ms(),
            })
            .expect("save gemini provider");
        assert_eq!(saved.provider, "gemini");

        // Verify upgrade path from a legacy pre-003 database without 'gemini' in CHECK
        let legacy_conn = Connection::open_in_memory().expect("legacy conn");
        legacy_conn
            .execute_batch(
                "CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, applied_at INTEGER NOT NULL);
                 CREATE TABLE llm_providers (
                     id TEXT PRIMARY KEY,
                     provider TEXT NOT NULL CHECK (provider IN ('anthropic', 'openai', 'ollama', 'custom')),
                     endpoint_url TEXT NOT NULL,
                     selected_model TEXT NOT NULL,
                     explanation_model TEXT NOT NULL,
                     voice_partner_mode TEXT NOT NULL,
                     voice_supported INTEGER NOT NULL DEFAULT 0,
                     secret_ref TEXT,
                     is_default INTEGER NOT NULL DEFAULT 0,
                     last_verified_at INTEGER NOT NULL,
                     UNIQUE(provider, endpoint_url)
                 );
                 INSERT INTO schema_migrations (version, applied_at) VALUES ('001_initial', 1), ('002_preferences', 1);
                 INSERT INTO llm_providers VALUES ('old-1', 'ollama', 'http://localhost:11434', 'qwen2.5-coder:7b', 'qwen2.5-coder:7b', 'Local', 0, NULL, 1, 1);",
            )
            .expect("seed legacy schema");
        Database::apply_migrations(&legacy_conn).expect("upgrade legacy schema");
        let legacy_db = Database {
            conn: Arc::new(Mutex::new(legacy_conn)),
        };
        let upgraded_gemini = legacy_db
            .save_llm_provider(LlmProviderRecord {
                id: String::new(),
                provider: "gemini".to_string(),
                endpoint_url: "https://generativelanguage.googleapis.com/v1beta".to_string(),
                selected_model: "gemini-2.5-pro".to_string(),
                explanation_model: "Gemini 2.5 Pro".to_string(),
                voice_partner_mode: "Piper / Speech bridge".to_string(),
                voice_supported: false,
                secret_ref: Some("vault:llm:gemini".to_string()),
                is_default: true,
                last_verified_at: current_time_ms(),
            })
            .expect("save gemini after migration");
        assert_eq!(upgraded_gemini.selected_model, "gemini-2.5-pro");
        assert_eq!(legacy_db.list_llm_providers().expect("list").len(), 2);
    }

    #[test]
    fn persists_workspace_layout_dimensions_in_sqlite() {
        let db = Database::open_in_memory().expect("db");
        let proj = db
            .upsert_project("bankai", "/tmp/bankai", None, None, false, None)
            .expect("project");

        db.save_workspace_layout(WorkspaceLayoutRecord {
            project_id: proj.id.clone(),
            active_sidebar_tab: "testing".into(),
            sidebar_open: true,
            ai_panel_open: true,
            bottom_panel_open: false,
            active_bottom_tab: "output".into(),
            active_chat_session_id: None,
            sidebar_width_px: Some(312),
            ai_panel_width_px: Some(420),
            bottom_panel_height_px: Some(260),
            updated_at: current_time_ms(),
        })
        .expect("save layout");

        let loaded = db
            .get_workspace_layout(&proj.id)
            .expect("query layout")
            .expect("layout exists");
        assert_eq!(loaded.active_sidebar_tab, "testing");
        assert!(!loaded.bottom_panel_open);
        assert_eq!(loaded.sidebar_width_px, Some(312));
        assert_eq!(loaded.ai_panel_width_px, Some(420));
        assert_eq!(loaded.bottom_panel_height_px, Some(260));
    }

    #[test]
    fn persists_and_toggles_mcp_servers_cleanly() {
        let db = Database::open_in_memory().expect("db");
        let srv = db
            .save_mcp_server("github-mcp", "http", "http://127.0.0.1:8080/mcp", "[]")
            .expect("save mcp");
        assert!(srv.enabled);

        db.toggle_mcp_server(&srv.id, false).expect("toggle");
        let list = db.list_mcp_servers().expect("list");
        assert_eq!(list.len(), 1);
        assert!(!list[0].enabled);

        db.delete_mcp_server(&srv.id).expect("delete");
        assert!(db.list_mcp_servers().unwrap().is_empty());
    }
}
