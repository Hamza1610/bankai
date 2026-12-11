export type ProjectProvider = 'github' | 'gitlab' | 'forgejo' | 'local';
export type ProjectStatus = 'ready' | 'missing' | 'cloning' | 'error';

export interface ProjectRecord {
  id: string;
  name: string;
  localPath: string;
  remoteUrl: string | null;
  provider: ProjectProvider | null;
  isGitRepo: boolean;
  activeBranch: string | null;
  status: ProjectStatus;
  isActive: boolean;
  astSymbolCount: number;
  lastOpenedAt: number;
  createdAt: number;
}

export type ActivityEventType =
  | 'project_cloned'
  | 'project_opened'
  | 'indexed'
  | 'tests_run'
  | 'git_connected'
  | 'ai_connected'
  | 'commit_reviewed';

export type ActivityTone = 'neutral' | 'success' | 'warning' | 'error';

export interface ActivityRecord {
  id: string;
  projectId: string | null;
  eventType: ActivityEventType;
  title: string;
  subtitle: string | null;
  tone: ActivityTone;
  createdAt: number;
}

export interface ContributionProfileRecord {
  id: string;
  projectId: string;
  policyTier: 'strict' | 'standard' | 'permissive';
  allowAiCommitText: boolean;
  allowAiPrText: boolean;
  sourcePath: string | null;
  rulesJson: string;
  updatedAt: number;
}

export interface FileTreeNode {
  name: string;
  relativePath: string;
  isDir: boolean;
  children: FileTreeNode[];
}

export interface SearchMatch {
  relativePath: string;
  lineNumber: number;
  lineText: string;
}

export interface GitStatusEntry {
  status: string;
  relativePath: string;
  staged?: boolean;
}

export interface IndexSummary {
  projectId: string;
  filesScanned: number;
  filesUpdated: number;
  totalSymbols: number;
  totalEdges: number;
  durationMs: number;
}

export interface IndexedSymbolRecord {
  id: string;
  projectId: string;
  fileId: string;
  relativePath: string;
  symbolName: string;
  kind: 'function' | 'method' | 'struct' | 'class' | 'enum' | 'interface' | 'module' | 'const';
  signature: string | null;
  startLine: number;
  endLine: number;
}

export interface SymbolEdgeRecord {
  id: string;
  projectId: string;
  relativePath: string;
  targetSymbolName: string;
  edgeKind: 'call' | 'import' | 'implement' | 'type_ref';
  lineNumber: number;
}

export interface WorkspaceLayoutRecord {
  projectId: string;
  activeSidebarTab: string;
  sidebarOpen: boolean;
  aiPanelOpen: boolean;
  bottomPanelOpen: boolean;
  activeBottomTab: string;
  activeChatSessionId: string | null;
  sidebarWidthPx?: number | null;
  aiPanelWidthPx?: number | null;
  bottomPanelHeightPx?: number | null;
  updatedAt: number;
}

export interface OpenTabRecord {
  id: string;
  projectId: string;
  relativePath: string;
  isActive: boolean;
  cursorLine: number;
  cursorCol: number;
  scrollTop: number;
  sortOrder: number;
}

export type PartnerMode = 'teach' | 'critical' | 'peer';

export interface ChatSessionRecord {
  id: string;
  projectId: string;
  title: string;
  mode: PartnerMode;
  linkedFile: string | null;
  linkedStartLine: number | null;
  linkedEndLine: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface ChatContextItem {
  id?: string;
  contextKind: 'file' | 'selection' | 'symbol' | 'diff' | 'issue';
  relativePath: string | null;
  startLine: number | null;
  endLine: number | null;
  label: string;
}

export interface ChatMessageRecord {
  id: string;
  sessionId: string;
  role: 'user' | 'partner';
  personaMode: PartnerMode;
  modelUsed: string | null;
  content: string;
  actionsJson: string;
  contexts: ChatContextItem[];
  createdAt: number;
}

export interface PtySpawnInfo {
  sessionId: string;
  shell: string;
}

export interface GitAccountRecord {
  id: string;
  provider: 'github' | 'gitlab' | 'forgejo';
  instanceUrl: string;
  username: string;
  displayName: string | null;
  email: string | null;
  avatarUrl: string | null;
  authMethod: 'pat' | 'oauth';
  scopesJson: string;
  secretRef: string;
  isDefault: boolean;
  connectedAt: number;
}

export interface LlmProviderRecord {
  id: string;
  provider: 'anthropic' | 'openai' | 'gemini' | 'ollama' | 'custom';
  endpointUrl: string;
  selectedModel: string;
  explanationModel: string;
  voicePartnerMode: string;
  voiceSupported: boolean;
  secretRef: string | null;
  isDefault: boolean;
  lastVerifiedAt: number;
}

export interface DirectoryEntry {
  name: string;
  fullPath: string;
  isGitRepo: boolean;
}

export interface DirectoryListing {
  currentPath: string;
  parentPath: string | null;
  entries: DirectoryEntry[];
}

export interface GitEnvironmentInfo {
  gitInstalled: boolean;
  gitVersion: string | null;
  userName: string | null;
  userEmail: string | null;
  credentialHelper: string | null;
  connectedProviders: string[];
}

export interface AppPreferencesRecord {
  theme: 'dark' | 'light';
  editorFontSize: number;
  interfaceDensity: 'comfortable' | 'compact';
  partnerDefaultMode: PartnerMode;
  voiceGuidanceEnabled: boolean;
  micOffByDefault: boolean;
  audioInputDevice: string;
  audioOutputDevice: string;
  pushToTalkShortcut: string;
  keybindingsJson: string;
  updatedAt: number;
}

export interface LocalDataStatsRecord {
  projectCount: number;
  activityCount: number;
  indexedFileCount: number;
  indexedSymbolCount: number;
  chatSessionCount: number;
  chatMessageCount: number;
}

export interface HttpProxyRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: string | null;
  timeoutMs?: number;
}

export interface HttpStreamProxyRequest extends HttpProxyRequest {
  streamId: string;
}

export interface HttpProxyResponse {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
}

export interface HostVerificationResult {
  verified: boolean;
  origin: string;
  cookieCount: number;
}

export type VoicePackState = 'ready' | 'missing' | 'partial' | 'corrupt';

export interface VoicePackStatus {
  status: VoicePackState;
  rootDir: string;
  totalBytes: number;
  downloadedFiles: number;
  requiredFiles: number;
  missingFiles: string[];
  errorMessage: string | null;
}

export interface VoicePackProgressEvent {
  currentFile: string;
  filesCompleted: number;
  totalFiles: number;
  bytesDownloaded: number;
  totalBytes: number;
  status: 'downloading' | 'verifying' | 'ready' | 'error';
}

export interface NativeMicChunkEvent {
  seq: number;
  samples: number[];
  rms: number;
}

export interface NativeMicSampleResult {
  pcm16k: number[];
  peakRms: number;
  byteCount: number;
  wavBytes: number[];
}

export interface PolicyValidationIssue {
  code: string;
  severity: 'error' | 'warning';
  message: string;
}

export interface PolicyValidationResult {
  allowed: boolean;
  issues: PolicyValidationIssue[];
  policyTier: string;
}

export interface ContributorProgression {
  level: string;
  score: number;
  projectCount: number;
  chatTurns: number;
  testsPassed: number;
  commitsReviewed: number;
  nextLevel: string | null;
  nextThreshold: number | null;
}

export interface TestRunRecord {
  id: string;
  projectId: string;
  suiteName: string;
  command: string;
  status: 'running' | 'passed' | 'failed' | 'error';
  passedCount: number;
  failedCount: number;
  durationMs: number | null;
  createdAt: number;
}

export interface ParsedTestCase {
  name: string;
  status: 'passed' | 'failed' | 'skipped';
  detail: string | null;
}

export interface ExecutedTestRunResult {
  testRun: TestRunRecord;
  command: string;
  exitCode: number;
  rawOutput: string;
  cases: ParsedTestCase[];
}

export interface DiscoveredTestSuite {
  id: string;
  label: string;
  command: string;
  framework: string;
  cases: string[];
}

export interface McpServerRecord {
  id: string;
  name: string;
  transport: 'stdio' | 'http';
  commandOrUrl: string;
  argsJson: string;
  enabled: boolean;
  createdAt: number;
}

export interface McpToolInfo {
  serverId: string;
  serverName: string;
  name: string;
  description: string;
  inputSchemaJson: string;
}
