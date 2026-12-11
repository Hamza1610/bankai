import { invoke } from '@tauri-apps/api/core';
import { listen, UnlistenFn } from '@tauri-apps/api/event';
import { open } from '@tauri-apps/plugin-dialog';
import type {
  ActivityEventType,
  ActivityRecord,
  ActivityTone,
  AppPreferencesRecord,
  ChatContextItem,
  ChatMessageRecord,
  ChatSessionRecord,
  ContributionProfileRecord,
  ContributorProgression,
  DirectoryListing,
  DiscoveredTestSuite,
  ExecutedTestRunResult,
  FileTreeNode,
  GitAccountRecord,
  GitEnvironmentInfo,
  GitStatusEntry,
  HostVerificationResult,
  HttpProxyRequest,
  HttpProxyResponse,
  HttpStreamProxyRequest,
  IndexedSymbolRecord,
  IndexSummary,
  LlmProviderRecord,
  LocalDataStatsRecord,
  McpServerRecord,
  McpToolInfo,
  NativeMicChunkEvent,
  NativeMicSampleResult,
  OpenTabRecord,
  PartnerMode,
  PolicyValidationResult,
  ProjectRecord,
  PtySpawnInfo,
  SearchMatch,
  SymbolEdgeRecord,
  TestRunRecord,
  VoicePackProgressEvent,
  VoicePackStatus,
  WorkspaceLayoutRecord,
} from './types';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function ensureTauri(): void {
  if (!isTauriRuntime()) {
    throw new Error(
      'Bankai desktop backend is not active. Launch via "npm run tauri dev" to access SQLite, local filesystem, and PTY terminal.'
    );
  }
}

export async function pickLocalDirectory(
  title: string = 'Open Repository Folder',
  defaultPath?: string
): Promise<string | null> {
  ensureTauri();
  const resolvedDefault = defaultPath || (await invoke<string>('get_home_dir'));
  const selected = await open({
    directory: true,
    multiple: false,
    title,
    defaultPath: resolvedDefault,
  });
  if (typeof selected === 'string') {
    return selected;
  }
  return null;
}

export async function pickReferenceFile(
  title: string = 'Attach Reference File',
  defaultPath?: string
): Promise<{ path: string; name: string; content: string } | null> {
  ensureTauri();
  const resolvedDefault = defaultPath || (await invoke<string>('get_home_dir'));
  const selected = await open({
    directory: false,
    multiple: false,
    title,
    defaultPath: resolvedDefault,
  });
  if (typeof selected !== 'string' || !selected) {
    return null;
  }
  const content = await invoke<string>('read_external_file_preview', { filePath: selected });
  const name = selected.split(/[\\/]/).pop() || selected;
  return { path: selected, name, content };
}

export const backendApi = {
  getHomeDir(): Promise<string> {
    ensureTauri();
    return invoke('get_home_dir');
  },

  listFilesystemDirectory(path?: string): Promise<DirectoryListing> {
    ensureTauri();
    return invoke('list_filesystem_directory', { path: path || null });
  },

  detectGitEnvironment(): Promise<GitEnvironmentInfo> {
    ensureTauri();
    return invoke('detect_git_environment');
  },

  listRecentProjects(): Promise<ProjectRecord[]> {
    ensureTauri();
    return invoke('list_recent_projects');
  },

  setActiveProject(projectId: string): Promise<ProjectRecord> {
    ensureTauri();
    return invoke('set_active_project', { projectId });
  },

  removeProject(projectId: string): Promise<void> {
    ensureTauri();
    return invoke('remove_project', { projectId });
  },

  openLocalProject(localPath: string): Promise<ProjectRecord> {
    ensureTauri();
    return invoke('open_local_project', { localPath });
  },

  cloneRepository(
    remoteUrl: string,
    destinationDir: string,
    branch?: string,
    providerHint?: string
  ): Promise<ProjectRecord> {
    ensureTauri();
    return invoke('clone_repository', {
      remoteUrl,
      destinationDir,
      branch: branch || null,
      providerHint: providerHint || null,
    });
  },

  listRecentActivities(limit: number = 20): Promise<ActivityRecord[]> {
    ensureTauri();
    return invoke('list_recent_activities', { limit });
  },

  recordActivity(
    projectId: string | null,
    eventType: ActivityEventType,
    title: string,
    subtitle: string | null,
    tone: ActivityTone = 'neutral'
  ): Promise<ActivityRecord> {
    ensureTauri();
    return invoke('record_activity', { projectId, eventType, title, subtitle, tone });
  },

  getContributionProfile(projectId: string): Promise<ContributionProfileRecord | null> {
    ensureTauri();
    return invoke('get_contribution_profile', { projectId });
  },

  updateContributionProfile(input: {
    projectId: string;
    policyTier: 'strict' | 'standard' | 'permissive';
    allowAiCommitText: boolean;
    allowAiPrText: boolean;
    sourcePath?: string | null;
    rulesJson: string;
  }): Promise<ContributionProfileRecord> {
    ensureTauri();
    return invoke('update_contribution_profile', {
      projectId: input.projectId,
      policyTier: input.policyTier,
      allowAiCommitText: input.allowAiCommitText,
      allowAiPrText: input.allowAiPrText,
      sourcePath: input.sourcePath ?? null,
      rulesJson: input.rulesJson,
    });
  },

  validatePolicyText(
    projectId: string,
    text: string,
    target: 'commit' | 'pr' = 'commit'
  ): Promise<PolicyValidationResult> {
    ensureTauri();
    return invoke('validate_policy_text', { projectId, text, target });
  },

  getContributorProgression(): Promise<ContributorProgression> {
    ensureTauri();
    return invoke('get_contributor_progression');
  },

  readProjectTree(localPath: string, maxDepth: number = 5): Promise<FileTreeNode[]> {
    ensureTauri();
    return invoke('read_project_tree', { localPath, maxDepth });
  },

  readWorkspaceFile(projectRoot: string, relativePath: string): Promise<string> {
    ensureTauri();
    return invoke('read_workspace_file', { projectRoot, relativePath });
  },

  writeWorkspaceFile(projectRoot: string, relativePath: string, content: string): Promise<void> {
    ensureTauri();
    return invoke('write_workspace_file', { projectRoot, relativePath, content });
  },

  readExternalFilePreview(filePath: string): Promise<string> {
    ensureTauri();
    return invoke('read_external_file_preview', { filePath });
  },

  searchWorkspaceText(
    projectRoot: string,
    query: string,
    maxResults: number = 100
  ): Promise<SearchMatch[]> {
    ensureTauri();
    return invoke('search_workspace_text', { projectRoot, query, maxResults });
  },

  gitWorkspaceStatus(projectRoot: string): Promise<GitStatusEntry[]> {
    ensureTauri();
    return invoke('git_workspace_status', { projectRoot });
  },

  gitFileDiff(projectRoot: string, relativePath: string): Promise<string> {
    ensureTauri();
    return invoke('git_file_diff', { projectRoot, relativePath });
  },

  gitStageFiles(projectRoot: string, relativePaths: string[]): Promise<void> {
    ensureTauri();
    return invoke('git_stage_files', { projectRoot, relativePaths });
  },

  gitUnstageFiles(projectRoot: string, relativePaths: string[]): Promise<void> {
    ensureTauri();
    return invoke('git_unstage_files', { projectRoot, relativePaths });
  },

  gitStagedDiff(projectRoot: string): Promise<string> {
    ensureTauri();
    return invoke('git_staged_diff', { projectRoot });
  },

  gitCommitReviewed(
    projectId: string,
    projectRoot: string,
    message: string,
    humanAttested: boolean
  ): Promise<string> {
    ensureTauri();
    return invoke('git_commit_reviewed', {
      projectId,
      projectRoot,
      message,
      humanAttested,
    });
  },

  indexProject(projectId: string, projectRoot: string): Promise<IndexSummary> {
    ensureTauri();
    return invoke('index_project', { projectId, projectRoot });
  },

  queryIndexedSymbols(
    projectId: string,
    query: string,
    limit: number = 50
  ): Promise<IndexedSymbolRecord[]> {
    ensureTauri();
    return invoke('query_indexed_symbols', { projectId, query, limit });
  },

  getSymbolReferences(projectId: string, symbolName: string): Promise<SymbolEdgeRecord[]> {
    ensureTauri();
    return invoke('get_symbol_references', { projectId, symbolName });
  },

  saveWorkspaceLayout(layout: WorkspaceLayoutRecord): Promise<void> {
    ensureTauri();
    return invoke('save_workspace_layout', { layout });
  },

  getWorkspaceLayout(projectId: string): Promise<WorkspaceLayoutRecord | null> {
    ensureTauri();
    return invoke('get_workspace_layout', { projectId });
  },

  upsertOpenTab(
    projectId: string,
    relativePath: string,
    isActive: boolean,
    cursorLine: number = 1,
    cursorCol: number = 1,
    scrollTop: number = 0
  ): Promise<OpenTabRecord[]> {
    ensureTauri();
    return invoke('upsert_open_tab', {
      projectId,
      relativePath,
      isActive,
      cursorLine,
      cursorCol,
      scrollTop,
    });
  },

  closeOpenTab(projectId: string, relativePath: string): Promise<OpenTabRecord[]> {
    ensureTauri();
    return invoke('close_open_tab', { projectId, relativePath });
  },

  listOpenTabs(projectId: string): Promise<OpenTabRecord[]> {
    ensureTauri();
    return invoke('list_open_tabs', { projectId });
  },

  createChatSession(
    projectId: string,
    title: string,
    mode: PartnerMode,
    linkedFile: string | null = null,
    linkedStartLine: number | null = null,
    linkedEndLine: number | null = null
  ): Promise<ChatSessionRecord> {
    ensureTauri();
    return invoke('create_chat_session', {
      projectId,
      title,
      mode,
      linkedFile,
      linkedStartLine,
      linkedEndLine,
    });
  },

  listChatSessions(projectId: string): Promise<ChatSessionRecord[]> {
    ensureTauri();
    return invoke('list_chat_sessions', { projectId });
  },

  appendChatMessage(
    sessionId: string,
    role: 'user' | 'partner',
    personaMode: PartnerMode,
    modelUsed: string | null,
    content: string,
    actionsJson: string,
    contexts: ChatContextItem[]
  ): Promise<ChatMessageRecord> {
    ensureTauri();
    return invoke('append_chat_message', {
      sessionId,
      role,
      personaMode,
      modelUsed,
      content,
      actionsJson,
      contexts,
    });
  },

  listChatMessages(sessionId: string): Promise<ChatMessageRecord[]> {
    ensureTauri();
    return invoke('list_chat_messages', { sessionId });
  },

  recordTestRun(input: {
    projectId: string;
    suiteName: string;
    command: string;
    status: 'running' | 'passed' | 'failed' | 'error';
    passedCount: number;
    failedCount: number;
    durationMs?: number | null;
  }): Promise<TestRunRecord> {
    ensureTauri();
    return invoke('record_test_run', {
      projectId: input.projectId,
      suiteName: input.suiteName,
      command: input.command,
      status: input.status,
      passedCount: input.passedCount,
      failedCount: input.failedCount,
      durationMs: input.durationMs ?? null,
    });
  },

  listTestRuns(projectId: string): Promise<TestRunRecord[]> {
    ensureTauri();
    return invoke('list_test_runs', { projectId });
  },

  discoverTestSuites(projectRoot: string): Promise<DiscoveredTestSuite[]> {
    ensureTauri();
    return invoke('discover_test_suites', { projectRoot });
  },

  runProjectTestSuite(
    projectId: string,
    projectRoot: string,
    suiteName: string,
    command: string
  ): Promise<ExecutedTestRunResult> {
    ensureTauri();
    return invoke('run_project_test_suite', {
      projectId,
      projectRoot,
      suiteName,
      command,
    });
  },

  ptySpawn(cwd: string, cols: number, rows: number): Promise<PtySpawnInfo> {
    ensureTauri();
    return invoke('pty_spawn', { cwd, cols, rows });
  },

  ptyWrite(sessionId: string, data: string): Promise<void> {
    ensureTauri();
    return invoke('pty_write', { sessionId, data });
  },

  ptyResize(sessionId: string, cols: number, rows: number): Promise<void> {
    ensureTauri();
    return invoke('pty_resize', { sessionId, cols, rows });
  },

  ptyKill(sessionId: string): Promise<void> {
    ensureTauri();
    return invoke('pty_kill', { sessionId });
  },

  onPtyData(sessionId: string, handler: (chunk: string) => void): Promise<UnlistenFn> {
    ensureTauri();
    return listen<string>(`pty://data/${sessionId}`, (event) => handler(event.payload));
  },

  onPtyExit(sessionId: string, handler: () => void): Promise<UnlistenFn> {
    ensureTauri();
    return listen(`pty://exit/${sessionId}`, () => handler());
  },

  saveGitAccount(account: GitAccountRecord): Promise<GitAccountRecord> {
    ensureTauri();
    return invoke('save_git_account', { account });
  },

  listGitAccounts(): Promise<GitAccountRecord[]> {
    ensureTauri();
    return invoke('list_git_accounts');
  },

  saveLlmProvider(provider: LlmProviderRecord): Promise<LlmProviderRecord> {
    ensureTauri();
    return invoke('save_llm_provider', { provider });
  },

  listLlmProviders(): Promise<LlmProviderRecord[]> {
    ensureTauri();
    return invoke('list_llm_providers');
  },

  saveSecret(secretRef: string, value: string): Promise<void> {
    ensureTauri();
    return invoke('save_secret', { secretRef, value });
  },

  getSecret(secretRef: string): Promise<string | null> {
    ensureTauri();
    return invoke('get_secret', { secretRef });
  },

  deleteSecret(secretRef: string): Promise<void> {
    ensureTauri();
    return invoke('delete_secret', { secretRef });
  },

  deleteGitAccount(accountId: string): Promise<void> {
    ensureTauri();
    return invoke('delete_git_account', { accountId });
  },

  deleteLlmProvider(providerId: string): Promise<void> {
    ensureTauri();
    return invoke('delete_llm_provider', { providerId });
  },

  getAppPreferences(): Promise<AppPreferencesRecord> {
    ensureTauri();
    return invoke('get_app_preferences');
  },

  saveAppPreferences(prefs: AppPreferencesRecord): Promise<AppPreferencesRecord> {
    ensureTauri();
    return invoke('save_app_preferences', { prefs });
  },

  getLocalDataStats(): Promise<LocalDataStatsRecord> {
    ensureTauri();
    return invoke('get_local_data_stats');
  },

  clearLocalHistory(): Promise<void> {
    ensureTauri();
    return invoke('clear_local_history');
  },

  proxyHttpRequest(request: HttpProxyRequest): Promise<HttpProxyResponse> {
    ensureTauri();
    return invoke('proxy_http_request', { request });
  },

  proxyHttpStream(request: HttpStreamProxyRequest): Promise<string> {
    ensureTauri();
    return invoke('proxy_http_stream', { request });
  },

  verifyHostInBrowser(instanceUrl: string, userAgent?: string): Promise<HostVerificationResult> {
    ensureTauri();
    return invoke('verify_host_in_browser', {
      instanceUrl,
      userAgent: userAgent ?? null,
    });
  },

  getVoicePackStatus(): Promise<VoicePackStatus> {
    ensureTauri();
    return invoke('get_voice_pack_status');
  },

  downloadVoicePack(): Promise<VoicePackStatus> {
    ensureTauri();
    return invoke('download_voice_pack');
  },

  deleteVoicePack(): Promise<void> {
    ensureTauri();
    return invoke('delete_voice_pack');
  },

  readVoiceModelAsset(relativePath: string): Promise<ArrayBuffer> {
    ensureTauri();
    return invoke<ArrayBuffer>('read_voice_model_asset', { relativePath });
  },

  startNativeMicCapture(deviceName?: string): Promise<string> {
    ensureTauri();
    return invoke('start_native_mic_capture', { deviceName: deviceName ?? null });
  },

  stopNativeMicCapture(): Promise<void> {
    ensureTauri();
    return invoke('stop_native_mic_capture');
  },

  recordNativeMicSample(durationMs = 2500, deviceName?: string): Promise<NativeMicSampleResult> {
    ensureTauri();
    return invoke('record_native_mic_sample', {
      durationMs,
      deviceName: deviceName ?? null,
    });
  },

  playNativeWavBytes(wavBytes: Uint8Array | number[]): Promise<void> {
    ensureTauri();
    return invoke('play_native_wav_bytes', {
      wavBytes: Array.isArray(wavBytes) ? wavBytes : Array.from(wavBytes),
    });
  },

  synthesizePiperSpeech(text: string): Promise<ArrayBuffer> {
    ensureTauri();
    return invoke<ArrayBuffer>('synthesize_piper_speech', { text });
  },

  onNativeMicAudio(cb: (ev: NativeMicChunkEvent) => void): Promise<UnlistenFn> {
    ensureTauri();
    return listen<NativeMicChunkEvent>('native-mic-audio', (ev) => cb(ev.payload));
  },

  onNativeMicError(cb: (ev: { message: string }) => void): Promise<UnlistenFn> {
    ensureTauri();
    return listen<{ message: string }>('native-mic-error', (ev) => cb(ev.payload));
  },

  onVoicePackProgress(cb: (event: VoicePackProgressEvent) => void): Promise<UnlistenFn> {
    ensureTauri();
    return listen<VoicePackProgressEvent>('voice-pack-progress', (ev) => cb(ev.payload));
  },

  logVoiceDebug(message: string): Promise<void> {
    if (!isTauriRuntime()) return Promise.resolve();
    return invoke('log_voice_debug', { message });
  },

  saveMcpServer(
    name: string,
    transport: 'stdio' | 'http',
    commandOrUrl: string,
    argsJson: string = '[]'
  ): Promise<McpServerRecord> {
    ensureTauri();
    return invoke('save_mcp_server', { name, transport, commandOrUrl, argsJson });
  },

  listMcpServers(): Promise<McpServerRecord[]> {
    ensureTauri();
    return invoke('list_mcp_servers');
  },

  toggleMcpServer(id: string, enabled: boolean): Promise<void> {
    ensureTauri();
    return invoke('toggle_mcp_server', { id, enabled });
  },

  deleteMcpServer(id: string): Promise<void> {
    ensureTauri();
    return invoke('delete_mcp_server', { id });
  },

  listMcpTools(serverId: string): Promise<McpToolInfo[]> {
    ensureTauri();
    return invoke('list_mcp_tools', { serverId });
  },

  callMcpTool(
    serverName: string,
    toolName: string,
    argumentsJson: string = '{}'
  ): Promise<string> {
    ensureTauri();
    return invoke('call_mcp_tool', { serverName, toolName, argumentsJson });
  },

  setWebviewZoom(scale: number): Promise<void> {
    if (!isTauriRuntime()) return Promise.resolve();
    return invoke('set_webview_zoom', { scale });
  },
};
