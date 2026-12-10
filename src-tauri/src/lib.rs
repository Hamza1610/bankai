pub mod db;
pub mod http_proxy;
pub mod indexer;
pub mod projects;
pub mod pty;
pub mod vault;
pub mod voice_audio;
pub mod voice_models;

use db::{
    ActivityRecord, AppPreferencesRecord, ChatContextItem, ChatMessageRecord, ChatSessionRecord,
    ContributionProfileRecord, Database, GitAccountRecord, IndexedSymbolRecord, LlmProviderRecord,
    LocalDataStatsRecord, OpenTabRecord, ProjectRecord, SymbolEdgeRecord, TestRunRecord,
    WorkspaceLayoutRecord,
};
use indexer::{
    get_symbol_references_impl, index_project_impl, query_indexed_symbols_impl, IndexSummary,
};
use projects::{
    clone_repository_impl, detect_git_environment_impl, get_home_dir_impl, git_file_diff_impl,
    git_workspace_status_impl, list_filesystem_directory_impl, open_local_project_impl,
    read_project_tree_impl, read_workspace_file_impl, search_workspace_text_impl,
    write_workspace_file_impl, DirectoryListing, FileTreeNode, GitEnvironmentInfo, GitStatusEntry,
    SearchMatch,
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
            save_git_account,
            list_git_accounts,
            save_llm_provider,
            list_llm_providers,
            read_project_tree,
            read_workspace_file,
            write_workspace_file,
            search_workspace_text,
            git_workspace_status,
            git_file_diff,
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
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
