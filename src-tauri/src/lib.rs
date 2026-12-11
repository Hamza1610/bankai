pub mod db;
pub mod http_proxy;
pub mod indexer;
pub mod mcp;
pub mod policy;
pub mod projects;
pub mod pty;
pub mod testing;
pub mod vault;
pub mod voice_audio;
pub mod voice_models;

use db::{
    ActivityRecord, AppPreferencesRecord, ChatContextItem, ChatMessageRecord, ChatSessionRecord,
    ContributionProfileRecord, Database, GitAccountRecord, IndexedSymbolRecord, LlmProviderRecord,
    LocalDataStatsRecord, McpServerRecord, OpenTabRecord, ProjectRecord, SymbolEdgeRecord,
    TestRunRecord, WorkspaceLayoutRecord,
};
use mcp::{mcp_call_tool_impl, mcp_list_tools_impl, McpToolInfo};
use testing::{
    discover_test_suites_impl, run_project_test_suite_impl, DiscoveredTestSuite,
    ExecutedTestRunResult,
};
use policy::{
    compute_contributor_progression, validate_authorship_text_impl, ContributorProgression,
    PolicyValidationResult,
};
use indexer::{
    get_symbol_references_impl, index_project_impl, query_indexed_symbols_impl, IndexSummary,
};
use projects::{
    clone_repository_impl, detect_git_environment_impl, get_home_dir_impl, git_commit_reviewed_impl,
    git_file_diff_impl, git_stage_files_impl, git_staged_diff_impl, git_unstage_files_impl,
    git_workspace_status_impl, list_filesystem_directory_impl, open_local_project_impl,
    read_external_file_preview_impl, read_project_tree_impl, read_workspace_file_impl,
    search_workspace_text_impl, write_workspace_file_impl, DirectoryListing, FileTreeNode,
    GitEnvironmentInfo, GitStatusEntry, SearchMatch,
};
use pty::{PtyManager, PtySpawnInfo};
use tauri::{AppHandle, Emitter, Manager, State};
use vault::SecretVault;

#[tauri::command]
fn get_home_dir() -> String {
    get_home_dir_impl()
}

#[tauri::command]
fn list_filesystem_directory(path: Option<String>) -> Result<DirectoryListing, String> {
    list_filesystem_directory_impl(path.as_deref())
}

#[tauri::command]
fn detect_git_environment(db: State<'_, Database>) -> GitEnvironmentInfo {
    detect_git_environment_impl(&db)
}

#[tauri::command]
fn list_recent_projects(db: State<'_, Database>) -> Result<Vec<ProjectRecord>, String> {
    db.list_recent_projects(true)
}

#[tauri::command]
fn set_active_project(db: State<'_, Database>, project_id: String) -> Result<ProjectRecord, String> {
    db.set_active_project(&project_id)
}

#[tauri::command]
fn remove_project(db: State<'_, Database>, project_id: String) -> Result<(), String> {
    db.remove_project(&project_id)
}

#[tauri::command]
async fn open_local_project(
    db: State<'_, Database>,
    local_path: String,
) -> Result<ProjectRecord, String> {
    let db_clone = db.inner().clone();
    tauri::async_runtime::spawn_blocking(move || open_local_project_impl(&db_clone, &local_path))
        .await
        .map_err(|e| format!("Task join error opening project: {e}"))?
}

#[tauri::command]
async fn clone_repository(
    db: State<'_, Database>,
    remote_url: String,
    destination_dir: String,
    branch: Option<String>,
    provider_hint: Option<String>,
) -> Result<ProjectRecord, String> {
    let db_clone = db.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        clone_repository_impl(
            &db_clone,
            &remote_url,
            &destination_dir,
            branch.as_deref(),
            provider_hint.as_deref(),
        )
    })
    .await
    .map_err(|e| format!("Task join error cloning repository: {e}"))?
}

#[tauri::command]
fn list_recent_activities(
    db: State<'_, Database>,
    limit: Option<i64>,
) -> Result<Vec<ActivityRecord>, String> {
    db.list_recent_activities(limit.unwrap_or(20))
}

#[tauri::command]
fn record_activity(
    db: State<'_, Database>,
    project_id: Option<String>,
    event_type: String,
    title: String,
    subtitle: Option<String>,
    tone: String,
) -> Result<ActivityRecord, String> {
    db.record_activity(
        project_id.as_deref(),
        &event_type,
        &title,
        subtitle.as_deref(),
        &tone,
    )
}

#[tauri::command]
fn get_contribution_profile(
    db: State<'_, Database>,
    project_id: String,
) -> Result<Option<ContributionProfileRecord>, String> {
    db.get_contribution_profile(&project_id)
}

#[tauri::command]
fn update_contribution_profile(
    db: State<'_, Database>,
    project_id: String,
    policy_tier: String,
    allow_ai_commit_text: bool,
    allow_ai_pr_text: bool,
    source_path: Option<String>,
    rules_json: String,
) -> Result<ContributionProfileRecord, String> {
    db.upsert_contribution_profile(
        &project_id,
        &policy_tier,
        allow_ai_commit_text,
        allow_ai_pr_text,
        source_path.as_deref(),
        &rules_json,
    )
}

#[tauri::command]
fn validate_policy_text(
    db: State<'_, Database>,
    project_id: String,
    text: String,
    target: Option<String>,
) -> Result<PolicyValidationResult, String> {
    let profile = db.get_contribution_profile(&project_id)?;
    Ok(validate_authorship_text_impl(
        &text,
        profile.as_ref(),
        target.as_deref().unwrap_or("commit"),
    ))
}

#[tauri::command]
fn get_contributor_progression(db: State<'_, Database>) -> Result<ContributorProgression, String> {
    let (project_count, chat_turns, tests_passed, commits_reviewed) =
        db.get_contributor_signal_counts()?;
    Ok(compute_contributor_progression(
        project_count,
        chat_turns,
        tests_passed,
        commits_reviewed,
    ))
}

#[tauri::command]
fn save_git_account(
    db: State<'_, Database>,
    account: GitAccountRecord,
) -> Result<GitAccountRecord, String> {
    db.save_git_account(account)
}

#[tauri::command]
fn list_git_accounts(db: State<'_, Database>) -> Result<Vec<GitAccountRecord>, String> {
    db.list_git_accounts()
}

#[tauri::command]
fn save_llm_provider(
    db: State<'_, Database>,
    provider: LlmProviderRecord,
) -> Result<LlmProviderRecord, String> {
    db.save_llm_provider(provider)
}

#[tauri::command]
fn list_llm_providers(db: State<'_, Database>) -> Result<Vec<LlmProviderRecord>, String> {
    db.list_llm_providers()
}

#[tauri::command]
async fn read_project_tree(
    local_path: String,
    max_depth: Option<usize>,
) -> Result<Vec<FileTreeNode>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        read_project_tree_impl(&local_path, max_depth.unwrap_or(5))
    })
    .await
    .map_err(|e| format!("Task join error reading project tree: {e}"))?
}

#[tauri::command]
fn read_workspace_file(project_root: String, relative_path: String) -> Result<String, String> {
    read_workspace_file_impl(&project_root, &relative_path)
}

#[tauri::command]
fn write_workspace_file(
    project_root: String,
    relative_path: String,
    content: String,
) -> Result<(), String> {
    write_workspace_file_impl(&project_root, &relative_path, &content)
}

#[tauri::command]
fn read_external_file_preview(file_path: String) -> Result<String, String> {
    read_external_file_preview_impl(&file_path)
}

#[tauri::command]
async fn search_workspace_text(
    project_root: String,
    query: String,
    max_results: Option<usize>,
) -> Result<Vec<SearchMatch>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        search_workspace_text_impl(&project_root, &query, max_results.unwrap_or(100))
    })
    .await
    .map_err(|e| format!("Task join error searching workspace: {e}"))?
}

#[tauri::command]
async fn git_workspace_status(project_root: String) -> Result<Vec<GitStatusEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || git_workspace_status_impl(&project_root))
        .await
        .map_err(|e| format!("Task join error checking git status: {e}"))?
}

#[tauri::command]
async fn git_file_diff(project_root: String, relative_path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || git_file_diff_impl(&project_root, &relative_path))
        .await
        .map_err(|e| format!("Task join error reading git diff: {e}"))?
}

#[tauri::command]
async fn git_stage_files(project_root: String, relative_paths: Vec<String>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || git_stage_files_impl(&project_root, &relative_paths))
        .await
        .map_err(|e| format!("Task join error staging files: {e}"))?
}

#[tauri::command]
async fn git_unstage_files(
    project_root: String,
    relative_paths: Vec<String>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        git_unstage_files_impl(&project_root, &relative_paths)
    })
    .await
    .map_err(|e| format!("Task join error unstaging files: {e}"))?
}

#[tauri::command]
async fn git_staged_diff(project_root: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || git_staged_diff_impl(&project_root))
        .await
        .map_err(|e| format!("Task join error reading staged diff: {e}"))?
}

#[tauri::command]
async fn git_commit_reviewed(
    db: State<'_, Database>,
    project_id: String,
    project_root: String,
    message: String,
    human_attested: bool,
) -> Result<String, String> {
    let db_clone = db.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        git_commit_reviewed_impl(&db_clone, &project_id, &project_root, &message, human_attested)
    })
    .await
    .map_err(|e| format!("Task join error creating reviewed commit: {e}"))?
}

#[tauri::command]
async fn index_project(
    db: State<'_, Database>,
    project_id: String,
    project_root: String,
) -> Result<IndexSummary, String> {
    let db_clone = db.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        index_project_impl(&db_clone, &project_id, &project_root)
    })
    .await
    .map_err(|e| format!("Task join error indexing project: {e}"))?
}

#[tauri::command]
fn query_indexed_symbols(
    db: State<'_, Database>,
    project_id: String,
    query: String,
    limit: Option<i64>,
) -> Result<Vec<IndexedSymbolRecord>, String> {
    query_indexed_symbols_impl(&db, &project_id, &query, limit.unwrap_or(50))
}

#[tauri::command]
fn get_symbol_references(
    db: State<'_, Database>,
    project_id: String,
    symbol_name: String,
) -> Result<Vec<SymbolEdgeRecord>, String> {
    get_symbol_references_impl(&db, &project_id, &symbol_name)
}

#[tauri::command]
fn save_workspace_layout(
    db: State<'_, Database>,
    layout: WorkspaceLayoutRecord,
) -> Result<(), String> {
    db.save_workspace_layout(layout)
}

#[tauri::command]
fn get_workspace_layout(
    db: State<'_, Database>,
    project_id: String,
) -> Result<Option<WorkspaceLayoutRecord>, String> {
    db.get_workspace_layout(&project_id)
}

#[tauri::command]
fn upsert_open_tab(
    db: State<'_, Database>,
    project_id: String,
    relative_path: String,
    is_active: bool,
    cursor_line: i64,
    cursor_col: i64,
    scroll_top: i64,
) -> Result<Vec<OpenTabRecord>, String> {
    db.upsert_open_tab(
        &project_id,
        &relative_path,
        is_active,
        cursor_line,
        cursor_col,
        scroll_top,
    )
}

#[tauri::command]
fn close_open_tab(
    db: State<'_, Database>,
    project_id: String,
    relative_path: String,
) -> Result<Vec<OpenTabRecord>, String> {
    db.close_open_tab(&project_id, &relative_path)
}

#[tauri::command]
fn list_open_tabs(db: State<'_, Database>, project_id: String) -> Result<Vec<OpenTabRecord>, String> {
    db.list_open_tabs(&project_id)
}

#[tauri::command]
fn create_chat_session(
    db: State<'_, Database>,
    project_id: String,
    title: String,
    mode: String,
    linked_file: Option<String>,
    linked_start_line: Option<i64>,
    linked_end_line: Option<i64>,
) -> Result<ChatSessionRecord, String> {
    db.create_chat_session(
        &project_id,
        &title,
        &mode,
        linked_file.as_deref(),
        linked_start_line,
        linked_end_line,
    )
}

#[tauri::command]
fn list_chat_sessions(
    db: State<'_, Database>,
    project_id: String,
) -> Result<Vec<ChatSessionRecord>, String> {
    db.list_chat_sessions(&project_id)
}

#[tauri::command]
fn append_chat_message(
    db: State<'_, Database>,
    session_id: String,
    role: String,
    persona_mode: String,
    model_used: Option<String>,
    content: String,
    actions_json: String,
    contexts: Vec<ChatContextItem>,
) -> Result<ChatMessageRecord, String> {
    db.append_chat_message(
        &session_id,
        &role,
        &persona_mode,
        model_used.as_deref(),
        &content,
        &actions_json,
        contexts,
    )
}

#[tauri::command]
fn list_chat_messages(
    db: State<'_, Database>,
    session_id: String,
) -> Result<Vec<ChatMessageRecord>, String> {
    db.list_chat_messages(&session_id)
}

#[tauri::command]
fn record_test_run(
    db: State<'_, Database>,
    project_id: String,
    suite_name: String,
    command: String,
    status: String,
    passed_count: i64,
    failed_count: i64,
    duration_ms: Option<i64>,
) -> Result<TestRunRecord, String> {
    db.record_test_run(
        &project_id,
        &suite_name,
        &command,
        &status,
        passed_count,
        failed_count,
        duration_ms,
    )
}

#[tauri::command]
fn list_test_runs(db: State<'_, Database>, project_id: String) -> Result<Vec<TestRunRecord>, String> {
    db.list_test_runs(&project_id)
}

#[tauri::command]
async fn discover_test_suites(project_root: String) -> Result<Vec<DiscoveredTestSuite>, String> {
    tauri::async_runtime::spawn_blocking(move || discover_test_suites_impl(&project_root))
        .await
        .map_err(|e| format!("Task join error discovering test suites: {e}"))
}

#[tauri::command]
async fn run_project_test_suite(
    db: State<'_, Database>,
    project_id: String,
    project_root: String,
    suite_name: String,
    command: String,
) -> Result<ExecutedTestRunResult, String> {
    let db_clone = db.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        run_project_test_suite_impl(&db_clone, &project_id, &project_root, &suite_name, &command)
    })
    .await
    .map_err(|e| format!("Task join error running test suite: {e}"))?
}

#[tauri::command]
fn pty_spawn(
    app: AppHandle,
    pty: State<'_, PtyManager>,
    cwd: String,
    cols: u16,
    rows: u16,
) -> Result<PtySpawnInfo, String> {
    pty.spawn_session(app, &cwd, cols, rows)
}

#[tauri::command]
fn pty_write(
    pty: State<'_, PtyManager>,
    session_id: String,
    data: String,
) -> Result<(), String> {
    pty.write_input(&session_id, &data)
}

#[tauri::command]
fn pty_resize(
    pty: State<'_, PtyManager>,
    session_id: String,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    pty.resize(&session_id, cols, rows)
}

#[tauri::command]
fn pty_kill(pty: State<'_, PtyManager>, session_id: String) -> Result<(), String> {
    pty.kill(&session_id)
}

#[tauri::command]
fn save_secret(
    vault: State<'_, SecretVault>,
    secret_ref: String,
    value: String,
) -> Result<(), String> {
    vault.save_secret(&secret_ref, &value)
}

#[tauri::command]
fn get_secret(
    vault: State<'_, SecretVault>,
    secret_ref: String,
) -> Result<Option<String>, String> {
    vault.get_secret(&secret_ref)
}

#[tauri::command]
fn delete_secret(vault: State<'_, SecretVault>, secret_ref: String) -> Result<(), String> {
    vault.delete_secret(&secret_ref)
}

#[tauri::command]
fn delete_git_account(
    db: State<'_, Database>,
    vault: State<'_, SecretVault>,
    account_id: String,
) -> Result<(), String> {
    if let Some(secret_ref) = db.delete_git_account(&account_id)? {
        let _ = vault.delete_secret(&secret_ref);
    }
    Ok(())
}

#[tauri::command]
fn delete_llm_provider(
    db: State<'_, Database>,
    vault: State<'_, SecretVault>,
    provider_id: String,
) -> Result<(), String> {
    if let Some(secret_ref) = db.delete_llm_provider(&provider_id)? {
        let _ = vault.delete_secret(&secret_ref);
    }
    Ok(())
}

#[tauri::command]
fn get_app_preferences(db: State<'_, Database>) -> Result<AppPreferencesRecord, String> {
    db.get_app_preferences()
}

#[tauri::command]
fn save_app_preferences(
    db: State<'_, Database>,
    prefs: AppPreferencesRecord,
) -> Result<AppPreferencesRecord, String> {
    db.save_app_preferences(prefs)
}

#[tauri::command]
fn get_local_data_stats(db: State<'_, Database>) -> Result<LocalDataStatsRecord, String> {
    db.get_local_data_stats()
}

#[tauri::command]
fn clear_local_history(db: State<'_, Database>) -> Result<(), String> {
    db.clear_local_history()
}

#[tauri::command]
async fn proxy_http_request(
    clearance_store: State<'_, http_proxy::HostClearanceStore>,
    request: http_proxy::HttpProxyRequest,
) -> Result<http_proxy::HttpProxyResponse, String> {
    http_proxy::proxy_http_request_impl(request, Some(clearance_store.inner())).await
}

#[tauri::command]
async fn proxy_http_stream(
    app: AppHandle,
    clearance_store: State<'_, http_proxy::HostClearanceStore>,
    request: http_proxy::HttpStreamProxyRequest,
) -> Result<String, String> {
    let event_name = format!("http-stream://{}", request.stream_id);
    let proxy_req = request.into_proxy();
    http_proxy::proxy_http_stream_impl(proxy_req, Some(clearance_store.inner()), move |chunk| {
        let _ = app.emit(&event_name, chunk.to_string());
    })
    .await
}

#[tauri::command]
async fn verify_host_in_browser(
    app: AppHandle,
    clearance_store: State<'_, http_proxy::HostClearanceStore>,
    instance_url: String,
    user_agent: Option<String>,
) -> Result<http_proxy::HostVerificationResult, String> {
    http_proxy::verify_host_in_browser_impl(
        app,
        clearance_store.inner().clone(),
        instance_url,
        user_agent,
    )
    .await
}

#[tauri::command]
fn get_voice_pack_status(app: AppHandle) -> Result<voice_models::VoicePackStatus, String> {
    let dir = app
        .path()
        .app_local_data_dir()
        .map_err(|e| format!("Failed locating app local data directory: {e}"))?;
    Ok(voice_models::inspect_voice_pack_status(&dir))
}

#[tauri::command]
async fn download_voice_pack(app: AppHandle) -> Result<voice_models::VoicePackStatus, String> {
    let dir = app
        .path()
        .app_local_data_dir()
        .map_err(|e| format!("Failed locating app local data directory: {e}"))?;
    voice_models::download_voice_pack_impl(Some(&app), &dir, voice_models::DEFAULT_VOICE_PACK_SPECS)
        .await
}

#[tauri::command]
fn delete_voice_pack(app: AppHandle) -> Result<(), String> {
    let dir = app
        .path()
        .app_local_data_dir()
        .map_err(|e| format!("Failed locating app local data directory: {e}"))?;
    voice_models::delete_voice_pack_dir(&dir)
}

#[tauri::command]
fn read_voice_model_asset(app: AppHandle, relative_path: String) -> Result<tauri::ipc::Response, String> {
    let dir = app
        .path()
        .app_local_data_dir()
        .map_err(|e| format!("Failed locating app local data directory: {e}"))?;
    let target = voice_models::resolve_voice_asset_path(&dir, &relative_path)?;
    let bytes = std::fs::read(&target)
        .map_err(|e| format!("Failed reading cached voice asset {relative_path}: {e}"))?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
fn start_native_mic_capture(
    app: AppHandle,
    recorder: State<'_, voice_audio::NativeMicRecorder>,
    device_name: Option<String>,
) -> Result<String, String> {
    recorder.start(app, device_name)
}

#[tauri::command]
fn stop_native_mic_capture(
    recorder: State<'_, voice_audio::NativeMicRecorder>,
) -> Result<(), String> {
    recorder.stop();
    Ok(())
}

#[tauri::command]
async fn record_native_mic_sample(
    duration_ms: Option<u64>,
    device_name: Option<String>,
) -> Result<voice_audio::NativeMicSampleResult, String> {
    let dur = duration_ms.unwrap_or(2500);
    tauri::async_runtime::spawn_blocking(move || {
        voice_audio::record_native_sample_blocking(dur, device_name.as_deref())
    })
    .await
    .map_err(|e| format!("Native mic test task failed: {e}"))?
}

#[tauri::command]
async fn play_native_wav_bytes(wav_bytes: Vec<u8>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || voice_audio::play_native_wav_bytes_blocking(&wav_bytes))
        .await
        .map_err(|e| format!("Native audio playback task failed: {e}"))?
}

#[tauri::command]
async fn synthesize_piper_speech(app: AppHandle, text: String) -> Result<tauri::ipc::Response, String> {
    let dir = app
        .path()
        .app_local_data_dir()
        .map_err(|e| format!("Failed locating app local data directory: {e}"))?;
    let wav_bytes = tauri::async_runtime::spawn_blocking(move || {
        voice_audio::synthesize_piper_wav_blocking(&dir, &text)
    })
    .await
    .map_err(|e| format!("Piper TTS task failed: {e}"))??;
    Ok(tauri::ipc::Response::new(wav_bytes))
}

#[tauri::command]
fn log_voice_debug(message: String) {
    eprintln!("[bankai-voice] {message}");
}

#[tauri::command]
fn save_mcp_server(
    db: State<'_, Database>,
    name: String,
    transport: String,
    command_or_url: String,
    args_json: String,
) -> Result<McpServerRecord, String> {
    db.save_mcp_server(&name, &transport, &command_or_url, &args_json)
}

#[tauri::command]
fn list_mcp_servers(db: State<'_, Database>) -> Result<Vec<McpServerRecord>, String> {
    db.list_mcp_servers()
}

#[tauri::command]
fn toggle_mcp_server(
    db: State<'_, Database>,
    id: String,
    enabled: bool,
) -> Result<(), String> {
    db.toggle_mcp_server(&id, enabled)
}

#[tauri::command]
fn delete_mcp_server(db: State<'_, Database>, id: String) -> Result<(), String> {
    db.delete_mcp_server(&id)
}

#[tauri::command]
async fn list_mcp_tools(
    db: State<'_, Database>,
    server_id: String,
) -> Result<Vec<McpToolInfo>, String> {
    let servers = db.list_mcp_servers()?;
    let target = servers
        .into_iter()
        .find(|s| s.id == server_id)
        .ok_or_else(|| format!("MCP server not found: {server_id}"))?;
    mcp_list_tools_impl(&target).await
}

#[tauri::command]
async fn call_mcp_tool(
    db: State<'_, Database>,
    server_name: String,
    tool_name: String,
    arguments_json: String,
) -> Result<String, String> {
    let servers = db.list_mcp_servers()?;
    let target = servers
        .into_iter()
        .find(|s| s.name == server_name)
        .ok_or_else(|| format!("MCP server not found: {server_name}"))?;
    mcp_call_tool_impl(&target, &tool_name, &arguments_json).await
}

#[tauri::command]
fn set_webview_zoom(window: tauri::WebviewWindow, scale: f64) -> Result<(), String> {
    let clamped = if scale.is_finite() {
        scale.clamp(0.75, 1.35)
    } else {
        1.0
    };
    window
        .set_zoom(clamped)
        .map_err(|e| format!("Failed updating WebView zoom: {e}"))
}

/// Computes `(initial_size, min_size)` in logical pixels so the main window and its
/// resize floor always fit comfortably inside the monitor's usable working area on
/// Windows, macOS, and Linux regardless of OS DPI scaling.
pub fn compute_responsive_window_bounds(
    work_area_logical_w: f64,
    work_area_logical_h: f64,
) -> ((f64, f64), (f64, f64)) {
    let safe_w = work_area_logical_w.max(640.0);
    let safe_h = work_area_logical_h.max(440.0);

    let min_w = 800.0_f64.min((safe_w - 24.0).max(600.0));
    let min_h = 540.0_f64.min((safe_h - 24.0).max(400.0));

    let target_w = (safe_w * 0.94).min(1360.0).max(min_w).min(safe_w);
    let target_h = (safe_h * 0.92).min(860.0).max(min_h).min(safe_h);

    ((target_w.round(), target_h.round()), (min_w.round(), min_h.round()))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "linux")]
    if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
        std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("Failed to locate app data dir: {e}"))?;
            let db_path = data_dir.join("bankai.db");
            let db = Database::open(&db_path)?;
            let secret_vault = SecretVault::open(&data_dir)?;
            app.manage(db);
            app.manage(PtyManager::default());
            app.manage(secret_vault);
            app.manage(http_proxy::HostClearanceStore::default());
            app.manage(voice_audio::NativeMicRecorder::default());

            if let Some(main_win) = app.get_webview_window("main") {
                if let Ok(Some(monitor)) = main_win.current_monitor() {
                    let wa = monitor.work_area();
                    let scale = monitor.scale_factor().max(0.5);
                    let logical_w = wa.size.width as f64 / scale;
                    let logical_h = wa.size.height as f64 / scale;
                    let ((target_w, target_h), (min_w, min_h)) =
                        compute_responsive_window_bounds(logical_w, logical_h);
                    let _ = main_win.set_min_size(Some(tauri::LogicalSize::new(min_w, min_h)));
                    let _ = main_win.set_size(tauri::LogicalSize::new(target_w, target_h));
                    let _ = main_win.center();
                }
            }

            #[cfg(target_os = "linux")]
            {
                use webkit2gtk::glib::object::ObjectExt;
                use webkit2gtk::{
                    DeviceInfoPermissionRequest, PermissionRequestExt, SettingsExt,
                    UserMediaPermissionRequest, WebViewExt,
                };
                if let Some(main_win) = app.get_webview_window("main") {
                    let _ = main_win.with_webview(|webview| {
                        let wk_webview = webview.inner();
                        if let Some(settings) = WebViewExt::settings(&wk_webview) {
                            settings.set_enable_media_stream(true);
                        }
                        wk_webview.connect_permission_request(|_, request| {
                            if request.is::<UserMediaPermissionRequest>()
                                || request.is::<DeviceInfoPermissionRequest>()
                            {
                                request.allow();
                                true
                            } else {
                                false
                            }
                        });
                    });
                }
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_home_dir,
            list_filesystem_directory,
            detect_git_environment,
            list_recent_projects,
            set_active_project,
            remove_project,
            open_local_project,
            clone_repository,
            list_recent_activities,
            record_activity,
            get_contribution_profile,
            update_contribution_profile,
            validate_policy_text,
            get_contributor_progression,
            save_git_account,
            list_git_accounts,
            save_llm_provider,
            list_llm_providers,
            read_project_tree,
            read_workspace_file,
            write_workspace_file,
            read_external_file_preview,
            search_workspace_text,
            git_workspace_status,
            git_file_diff,
            git_stage_files,
            git_unstage_files,
            git_staged_diff,
            git_commit_reviewed,
            index_project,
            query_indexed_symbols,
            get_symbol_references,
            save_workspace_layout,
            get_workspace_layout,
            upsert_open_tab,
            close_open_tab,
            list_open_tabs,
            create_chat_session,
            list_chat_sessions,
            append_chat_message,
            list_chat_messages,
            record_test_run,
            list_test_runs,
            discover_test_suites,
            run_project_test_suite,
            pty_spawn,
            pty_write,
            pty_resize,
            pty_kill,
            save_secret,
            get_secret,
            delete_secret,
            delete_git_account,
            delete_llm_provider,
            get_app_preferences,
            save_app_preferences,
            get_local_data_stats,
            clear_local_history,
            proxy_http_request,
            proxy_http_stream,
            verify_host_in_browser,
            get_voice_pack_status,
            download_voice_pack,
            delete_voice_pack,
            read_voice_model_asset,
            start_native_mic_capture,
            stop_native_mic_capture,
            record_native_mic_sample,
            play_native_wav_bytes,
            synthesize_piper_speech,
            log_voice_debug,
            save_mcp_server,
            list_mcp_servers,
            toggle_mcp_server,
            delete_mcp_server,
            list_mcp_tools,
            call_mcp_tool,
            set_webview_zoom,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::compute_responsive_window_bounds;

    #[test]
    fn clamps_initial_and_minimum_bounds_within_compact_work_area() {
        // 1920x1080 at 150% DPI -> ~1280x672 working area
        let ((tw, th), (mw, mh)) = compute_responsive_window_bounds(1280.0, 672.0);
        assert!(tw <= 1280.0 && tw >= mw);
        assert!(th <= 672.0 && th >= mh);
        assert!(mw <= 800.0 && mh <= 540.0);

        // Smaller 1024x540 netbook screen
        let ((stw, sth), (smw, smh)) = compute_responsive_window_bounds(1024.0, 540.0);
        assert!(stw <= 1024.0 && sth <= 540.0);
        assert!(smw <= 800.0 && smh <= 516.0);

        // Large 1440p monitor stays nicely bounded
        let ((ltw, lth), (lmw, lmh)) = compute_responsive_window_bounds(2560.0, 1400.0);
        assert_eq!((ltw, lth), (1360.0, 860.0));
        assert_eq!((lmw, lmh), (800.0, 540.0));
    }
}
