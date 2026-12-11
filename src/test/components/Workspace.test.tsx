import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { Workspace, WorkspaceService } from '@/components/workspace/Workspace';
import { DEFAULT_APP_PREFERENCES } from '@/components/settings/SettingsPage';
import type {
  ContributionProfileRecord,
  FileTreeNode,
  ProjectRecord,
} from '@/features/backend/types';

function makeProject(): ProjectRecord {
  const now = Date.now();
  return {
    id: 'proj-btc',
    name: 'bitcoin/bitcoin',
    localPath: '/home/dev/src/bitcoin',
    remoteUrl: 'https://github.com/bitcoin/bitcoin.git',
    provider: 'github',
    isGitRepo: true,
    activeBranch: 'master',
    status: 'ready',
    isActive: true,
    astSymbolCount: 2,
    lastOpenedAt: now,
    createdAt: now,
  };
}

function makeProfile(): ContributionProfileRecord {
  return {
    id: 'prof-1',
    projectId: 'proj-btc',
    policyTier: 'strict',
    allowAiCommitText: false,
    allowAiPrText: false,
    sourcePath: 'CONTRIBUTING.md',
    rulesJson: '{}',
    updatedAt: Date.now(),
  };
}

const sampleTree: FileTreeNode[] = [
  {
    name: 'src',
    relativePath: 'src',
    isDir: true,
    children: [
      {
        name: 'validation.cpp',
        relativePath: 'src/validation.cpp',
        isDir: false,
        children: [],
      },
      {
        name: 'fee_tests.cpp',
        relativePath: 'src/fee_tests.cpp',
        isDir: false,
        children: [],
      },
    ],
  },
  {
    name: 'Cargo.toml',
    relativePath: 'Cargo.toml',
    isDir: false,
    children: [],
  },
];

const sampleValidationCode = [
  '// Fee estimation',
  'CAmount CalculatePackageFee(const Package& pkg) {',
  '  if (pkg.empty()) return 0;',
  '  return 42;',
  '}',
].join('\n');

function createWorkspaceService(overrides: Partial<WorkspaceService> = {}): WorkspaceService {
  return {
    readProjectTree: vi.fn().mockResolvedValue(sampleTree),
    readWorkspaceFile: vi.fn().mockImplementation(async (_root, rel) => {
      if (rel === 'src/validation.cpp') return sampleValidationCode;
      if (rel === 'src/fee_tests.cpp') return '// fee tests';
      return '[package]\nname = "demo"';
    }),
    writeWorkspaceFile: vi.fn().mockResolvedValue(undefined),
    searchWorkspaceText: vi.fn().mockResolvedValue([
      {
        relativePath: 'src/validation.cpp',
        lineNumber: 2,
        lineText: 'CAmount CalculatePackageFee(const Package& pkg) {',
      },
    ]),
    gitWorkspaceStatus: vi.fn().mockResolvedValue([
      { status: 'M', relativePath: 'src/validation.cpp' },
    ]),
    gitFileDiff: vi.fn().mockResolvedValue('+ return 42;'),
    indexProject: vi.fn().mockResolvedValue({
      projectId: 'proj-btc',
      filesScanned: 2,
      filesUpdated: 2,
      totalSymbols: 2,
      totalEdges: 1,
      durationMs: 12,
    }),
    queryIndexedSymbols: vi.fn().mockResolvedValue([
      {
        id: 'sym-1',
        projectId: 'proj-btc',
        fileId: 'file-1',
        relativePath: 'src/validation.cpp',
        symbolName: 'CalculatePackageFee',
        kind: 'function',
        signature: 'CAmount CalculatePackageFee(const Package& pkg)',
        startLine: 2,
        endLine: 5,
      },
    ]),
    listOpenTabs: vi.fn().mockResolvedValue([]),
    upsertOpenTab: vi.fn().mockResolvedValue([]),
    closeOpenTab: vi.fn().mockResolvedValue([]),
    ...overrides,
  };
}

describe('Workspace IDE Shell (Phase 3)', () => {
  it('opens files from Explorer into multi-tab CodeEditor, supports editing/saving, and closes tabs', async () => {
    const service = createWorkspaceService();
    render(
      <Workspace
        project={makeProject()}
        profile={makeProfile()}
        llmConfig={null}
        onOpenProject={() => {}}
        onOpenSettings={() => {}}
        service={service}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('validation.cpp')).toBeInTheDocument();
    });

    // Click validation.cpp and fee_tests.cpp to open multi-tab editor
    fireEvent.click(screen.getByText('validation.cpp'));
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /validation\.cpp/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('fee_tests.cpp'));
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /fee_tests\.cpp/i })).toBeInTheDocument();
    });

    // Switch back to validation.cpp and test line selection highlight
    fireEvent.click(screen.getByRole('tab', { name: /validation\.cpp/i }));
    fireEvent.click(screen.getByText('CAmount CalculatePackageFee(const Package& pkg) {'));
    expect(screen.getByText('lines 2–2')).toBeInTheDocument();

    // Switch to Edit mode and Save modified content
    fireEvent.click(screen.getByTitle('Edit file text'));
    const textarea = screen.getByLabelText('Edit validation.cpp') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: `${sampleValidationCode}\n// edited` } });
    fireEvent.click(screen.getByRole('button', { name: /Save/i }));

    await waitFor(() => {
      expect(service.writeWorkspaceFile).toHaveBeenCalledWith(
        '/home/dev/src/bitcoin',
        'src/validation.cpp',
        `${sampleValidationCode}\n// edited`
      );
    });

    // Close validation.cpp tab
    fireEvent.click(screen.getByRole('button', { name: 'Close tab validation.cpp' }));
    expect(screen.queryByRole('tab', { name: /validation\.cpp/i })).not.toBeInTheDocument();
  });

  it('activates TopMenuBar dropdowns, slides AI Partner drawer open/closed, and opens Quick Open', async () => {
    const service = createWorkspaceService();
    render(
      <Workspace
        project={makeProject()}
        profile={makeProfile()}
        llmConfig={null}
        onOpenProject={() => {}}
        onOpenSettings={() => {}}
        service={service}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('validation.cpp')).toBeInTheDocument();
    });

    expect(screen.getByLabelText('AI Partner Panel')).toBeInTheDocument();

    // Collapse AI Partner drawer via TopMenuBar View menu
    fireEvent.click(screen.getByRole('button', { name: 'View' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Toggle AI Partner Panel/i }));
    expect(screen.queryByLabelText('AI Partner Panel')).not.toBeInTheDocument();

    // Slide AI Partner drawer back open via collapsed handle
    fireEvent.click(screen.getByRole('button', { name: 'Open AI Partner Panel' }));
    expect(screen.getByLabelText('AI Partner Panel')).toBeInTheDocument();

    // Open Quick Open via File menu
    fireEvent.click(screen.getByRole('button', { name: 'File' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Open File/i }));
    expect(screen.getByRole('dialog', { name: 'Quick Open' })).toBeInTheDocument();
  });

  it('supports Search, Source Control diffs, Remote Explorer, and Terminal/Problems/Output panels', async () => {
    const service = createWorkspaceService();
    render(
      <Workspace
        project={makeProject()}
        profile={makeProfile()}
        llmConfig={null}
        onOpenProject={() => {}}
        onOpenSettings={() => {}}
        service={service}
      />
    );

    await waitFor(() => {
      expect(service.indexProject).toHaveBeenCalled();
    });

    // Search view
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    fireEvent.change(screen.getByPlaceholderText(/Search code or symbols/i), {
      target: { value: 'CalculatePackageFee' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Run workspace search' }));

    await waitFor(() => {
      expect(screen.getByText('INDEXED SYMBOLS (1)')).toBeInTheDocument();
      expect(screen.getByText('TEXT MATCHES (1)')).toBeInTheDocument();
    });

    // Source Control view + diff modal
    fireEvent.click(screen.getByRole('button', { name: 'Source Control' }));
    await waitFor(() => {
      expect(screen.getByText('CHANGES (1)')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText('src/validation.cpp'));
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'Git Diff' })).toBeInTheDocument();
      expect(screen.getByText('+ return 42;')).toBeInTheDocument();
    });

    // Remote Explorer view
    fireEvent.click(screen.getByRole('button', { name: 'Remote Explorer' }));
    expect(screen.getByText('REMOTE EXPLORER')).toBeInTheDocument();
    expect(screen.getByText('No remote host connected')).toBeInTheDocument();
    expect(screen.getByText('localhost · Local workspace')).toBeInTheDocument();

    // Bottom panel tabs: PROBLEMS & OUTPUT
    fireEvent.click(screen.getByRole('button', { name: /PROBLEMS/i }));
    expect(screen.getByText(/Strict AI Authorship Policy active/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'OUTPUT' }));
    expect(screen.getByText(/Indexed 2 files/i)).toBeInTheDocument();
  });

  it('removes duplicate Open project/Settings buttons, resizes panes by dragging, and updates font size immediately', async () => {
    localStorage.clear();
    const service = createWorkspaceService();
    const { rerender } = render(
      <Workspace
        project={makeProject()}
        profile={makeProfile()}
        llmConfig={null}
        preferences={{ ...DEFAULT_APP_PREFERENCES, editorFontSize: 13 }}
        onOpenProject={() => {}}
        onOpenSettings={() => {}}
        service={service}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('validation.cpp')).toBeInTheDocument();
    });

    // Only ActivityBar gear button has name "Settings"; no duplicate "Open project" buttons
    expect(screen.queryByRole('button', { name: /Open project/i })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Settings$/i })).toHaveLength(1);

    // Drag Primary Sidebar separator +40px
    const sidebar = screen.getByLabelText('Primary Sidebar');
    const sidebarSep = screen.getByRole('separator', { name: 'Resize Primary Sidebar' });
    fireEvent.mouseDown(sidebarSep, { clientX: 256 });
    fireEvent.mouseMove(window, { clientX: 296 });
    fireEvent.mouseUp(window);
    expect(sidebar).toHaveStyle({ width: '296px' });

    // Drag AI Partner Panel separator left -60px (widens drawer +60px)
    const aiPanel = screen.getByLabelText('AI Partner Panel');
    const aiSep = screen.getByRole('separator', { name: 'Resize AI Partner Panel' });
    fireEvent.mouseDown(aiSep, { clientX: 900 });
    fireEvent.mouseMove(window, { clientX: 840 });
    fireEvent.mouseUp(window);
    expect(aiPanel).toHaveStyle({ width: '420px' });

    // Drag Terminal separator up -50px (tallens bottom panel +50px)
    const termSep = screen.getByRole('separator', { name: 'Resize Terminal Panel' });
    const termContainer = termSep.nextElementSibling as HTMLElement;
    fireEvent.mouseDown(termSep, { clientY: 600 });
    fireEvent.mouseMove(window, { clientY: 550 });
    fireEvent.mouseUp(window);
    expect(termContainer).toHaveStyle({ height: '258px' });

    // Open a file and verify live editorFontSize update applies to code lines & gutter immediately
    fireEvent.click(screen.getByText('validation.cpp'));
    await waitFor(() => {
      expect(screen.getByText('CAmount CalculatePackageFee(const Package& pkg) {')).toBeInTheDocument();
    });

    rerender(
      <Workspace
        project={makeProject()}
        profile={makeProfile()}
        llmConfig={null}
        preferences={{ ...DEFAULT_APP_PREFERENCES, editorFontSize: 18 }}
        onOpenProject={() => {}}
        onOpenSettings={() => {}}
        service={service}
      />
    );

    const codeLine = screen.getByText('CAmount CalculatePackageFee(const Package& pkg) {');
    const viewport = codeLine.closest('div[style]') as HTMLElement;
    expect(viewport).toHaveStyle({ fontSize: '18px' });
    const lineNumSpan = codeLine.previousElementSibling as HTMLElement;
    expect(lineNumSpan).toHaveStyle({ fontSize: '17px' });
  });

  it('supports full-range expansion, shrink-to-collapse, terminal maximize, and Terminal in Editor Tab', async () => {
    localStorage.clear();
    const service = createWorkspaceService();
    render(
      <Workspace
        project={makeProject()}
        profile={makeProfile()}
        llmConfig={null}
        onOpenProject={() => {}}
        onOpenSettings={() => {}}
        service={service}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('validation.cpp')).toBeInTheDocument();
    });

    // Expand Primary Sidebar well beyond 520px, then shrink inward to collapse leaving ActivityBar icons
    const sidebar = screen.getByLabelText('Primary Sidebar');
    const sidebarSep = screen.getByRole('separator', { name: 'Resize Primary Sidebar' });
    fireEvent.mouseDown(sidebarSep, { clientX: 256 });
    fireEvent.mouseMove(window, { clientX: 706 });
    fireEvent.mouseUp(window);
    expect(sidebar).toHaveStyle({ width: '706px' });

    fireEvent.mouseDown(sidebarSep, { clientX: 706 });
    fireEvent.mouseMove(window, { clientX: 40 });
    fireEvent.mouseUp(window);
    expect(screen.queryByLabelText('Primary Sidebar')).not.toBeInTheDocument();

    // Clicking Explorer icon in ActivityBar re-opens Primary Sidebar cleanly
    fireEvent.click(screen.getByRole('button', { name: 'Explorer' }));
    expect(screen.getByLabelText('Primary Sidebar')).toBeInTheDocument();

    // Expand AI Partner Panel beyond 640px, then shrink inward to collapse
    const aiPanel = screen.getByLabelText('AI Partner Panel');
    const aiSep = screen.getByRole('separator', { name: 'Resize AI Partner Panel' });
    fireEvent.mouseDown(aiSep, { clientX: 900 });
    fireEvent.mouseMove(window, { clientX: 550 });
    fireEvent.mouseUp(window);
    expect(aiPanel).toHaveStyle({ width: '710px' });

    fireEvent.mouseDown(aiSep, { clientX: 550 });
    fireEvent.mouseMove(window, { clientX: 1200 });
    fireEvent.mouseUp(window);
    expect(screen.queryByLabelText('AI Partner Panel')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open AI Partner Panel' })).toBeInTheDocument();

    // Expand Terminal panel beyond 520px and toggle Maximize / Restore
    const termSep = screen.getByRole('separator', { name: 'Resize Terminal Panel' });
    const termContainer = termSep.nextElementSibling as HTMLElement;
    fireEvent.mouseDown(termSep, { clientY: 600 });
    fireEvent.mouseMove(window, { clientY: 240 });
    fireEvent.mouseUp(window);
    expect(termContainer).toHaveStyle({ height: '568px' });

    fireEvent.click(screen.getByRole('button', { name: 'Maximize panel height' }));
    expect(screen.getByRole('button', { name: 'Restore panel size' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Restore panel size' }));

    // Open full interactive Terminal inside Editor Tab from TopMenuBar -> Terminal
    fireEvent.click(screen.getByRole('button', { name: 'Terminal' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Open Terminal in Editor Tab/i }));
    expect(screen.getByRole('tab', { name: /^Terminal$/i })).toBeInTheDocument();
    expect(screen.getByLabelText('Editor Terminal Viewport')).toBeInTheDocument();
  });

  it('displays dynamic contributor progression and edits/saves contribution policy live', async () => {
    localStorage.clear();
    const updateContributionProfile = vi.fn().mockResolvedValue({
      id: 'prof-1',
      projectId: 'proj-btc',
      policyTier: 'permissive',
      allowAiCommitText: true,
      allowAiPrText: false,
      sourcePath: 'Manual policy override',
      rulesJson: JSON.stringify({
        strictHumanAuthorship: false,
        blockedTools: ['dispatch_subagent'],
        blockedPatterns: ['WIP DO NOT MERGE'],
      }),
      updatedAt: Date.now(),
    });
    const service = createWorkspaceService({
      updateContributionProfile,
      getContributorProgression: vi.fn().mockResolvedValue({
        level: 'Explorer',
        score: 48,
        projectCount: 2,
        chatTurns: 4,
        testsPassed: 1,
        commitsReviewed: 0,
        nextLevel: 'Active contributor',
        nextThreshold: 120,
      }),
    });
    const onProfileUpdated = vi.fn();

    render(
      <Workspace
        project={makeProject()}
        profile={makeProfile()}
        llmConfig={null}
        onOpenProject={() => {}}
        onOpenSettings={() => {}}
        onProfileUpdated={onProfileUpdated}
        service={service}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Explorer')).toBeInTheDocument();
    });

    // Click policy pill in StatusBar to open Contribution Policy & Tool Firewall Editor
    fireEvent.click(screen.getByRole('button', { name: /Strict AI policy/i }));
    expect(
      screen.getByRole('dialog', { name: 'Contribution Policy' })
    ).toBeInTheDocument();

    // Test the authorship rule screener inside the modal
    fireEvent.change(screen.getByLabelText(/Test Authorship Rule Validator/i), {
      target: { value: 'Fix bug\nCo-Authored-By: Claude' },
    });
    expect(screen.getByText(/AI Co-Authored-By trailer/i)).toBeInTheDocument();

    // Switch to Permissive Policy, block dispatch_subagent, enter custom phrase, and Save
    fireEvent.click(screen.getByRole('button', { name: /Permissive Policy/i }));
    fireEvent.click(screen.getByLabelText('dispatch_subagent'));
    fireEvent.change(screen.getByLabelText(/Custom Blocked Commit/i), {
      target: { value: 'WIP DO NOT MERGE' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save Policy/i }));

    await waitFor(() => {
      expect(updateContributionProfile).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: 'proj-btc',
          policyTier: 'permissive',
        })
      );
    });
    expect(onProfileUpdated).toHaveBeenCalledWith(
      expect.objectContaining({ policyTier: 'permissive' })
    );
    expect(screen.getByRole('button', { name: /Permissive policy/i })).toBeInTheDocument();
  });

  it('stages changes and enforces human authorship policy in CommitReviewModal', async () => {
    localStorage.clear();
    let statusRows: Array<{ status: string; relativePath: string; staged: boolean }> = [
      { status: 'M', relativePath: 'src/validation.cpp', staged: false },
    ];
    const gitStageFiles = vi.fn().mockImplementation(async (_root: string, paths: string[]) => {
      statusRows = statusRows.map((row) =>
        paths.includes(row.relativePath) ? { ...row, status: 'M', staged: true } : row
      );
    });
    const gitCommitReviewed = vi.fn().mockResolvedValue('9f2a1c3');
    const getContributorProgression = vi
      .fn()
      .mockResolvedValueOnce({
        level: 'New contributor',
        score: 10,
        projectCount: 1,
        chatTurns: 0,
        testsPassed: 0,
        commitsReviewed: 0,
        nextLevel: 'Explorer',
        nextThreshold: 30,
      })
      .mockResolvedValue({
        level: 'Explorer',
        score: 35,
        projectCount: 1,
        chatTurns: 0,
        testsPassed: 0,
        commitsReviewed: 1,
        nextLevel: 'Active contributor',
        nextThreshold: 120,
      });

    const service = createWorkspaceService({
      gitWorkspaceStatus: vi.fn().mockImplementation(async () => statusRows),
      gitStageFiles,
      gitStagedDiff: vi.fn().mockResolvedValue('diff --git a/src/validation.cpp b/src/validation.cpp\n+return 42;'),
      validatePolicyText: vi.fn().mockResolvedValue({
        allowed: true,
        issues: [],
        policyTier: 'strict',
      }),
      gitCommitReviewed,
      getContributorProgression,
    });

    render(
      <Workspace
        project={makeProject()}
        profile={makeProfile()}
        llmConfig={null}
        onOpenProject={() => {}}
        onOpenSettings={() => {}}
        service={service}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Source Control' }));
    await waitFor(() => {
      expect(screen.getByText('src/validation.cpp')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Review & Commit/i }));
    const dialog = screen.getByRole('dialog', { name: 'Commit Review' });
    expect(dialog).toBeInTheDocument();

    // Stage file inside Commit Review Modal
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stage src/validation.cpp' }));
    await waitFor(() => {
      expect(gitStageFiles).toHaveBeenCalledWith('/home/dev/src/bitcoin', ['src/validation.cpp']);
      expect(screen.getByText(/Staged Changes \(1\)/i)).toBeInTheDocument();
    });

    // AI attribution text is blocked cleanly under strict policy
    const msgInput = screen.getByLabelText(/Human-Authored Commit Message/i);
    fireEvent.change(msgInput, {
      target: { value: 'mempool: fee update\n\nCo-Authored-By: Claude' },
    });
    expect(screen.getByText(/AI Co-Authored-By trailer/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Confirm & Commit/i })).toBeDisabled();

    // Human-authored commit + attestation enables Confirm & Commit and updates progression
    fireEvent.change(msgInput, {
      target: { value: 'mempool: validate empty package before calculating fees' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: /human contributor/i }));
    fireEvent.click(screen.getByRole('button', { name: /Confirm & Commit/i }));

    await waitFor(() => {
      expect(gitCommitReviewed).toHaveBeenCalledWith(
        'proj-btc',
        '/home/dev/src/bitcoin',
        'mempool: validate empty package before calculating fees',
        true
      );
      expect(screen.getByText('9f2a1c3')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => {
      expect(screen.getByText('Explorer')).toBeInTheDocument();
    });
  });

  it('discovers test suites, runs tests into TestResultsModal, and syncs layout dimensions to SQLite', async () => {
    localStorage.clear();
    const saveWorkspaceLayout = vi.fn().mockResolvedValue(undefined);
    const runProjectTestSuite = vi.fn().mockResolvedValue({
      testRun: {
        id: 'run-1',
        projectId: 'proj-btc',
        suiteName: 'Rust Cargo Tests',
        command: 'cargo test',
        status: 'passed',
        passedCount: 28,
        failedCount: 0,
        durationMs: 142,
        createdAt: Date.now(),
      },
      command: 'cargo test',
      exitCode: 0,
      rawOutput: 'test result: ok. 28 passed; 0 failed;',
      cases: [
        { name: 'policy::tests::rejects_ai', status: 'passed', detail: null },
        { name: 'db::tests::enforces_constraints', status: 'passed', detail: null },
      ],
    });
    const service = createWorkspaceService({
      discoverTestSuites: vi.fn().mockResolvedValue([
        {
          id: 'cargo-test',
          label: 'Rust Cargo Tests',
          command: 'cargo test',
          framework: 'cargo',
          cases: ['src-tauri/src/policy.rs'],
        },
      ]),
      runProjectTestSuite,
      listTestRuns: vi.fn().mockResolvedValue([]),
      getWorkspaceLayout: vi.fn().mockResolvedValue({
        projectId: 'proj-btc',
        activeSidebarTab: 'testing',
        sidebarOpen: true,
        aiPanelOpen: true,
        bottomPanelOpen: true,
        activeBottomTab: 'terminal',
        activeChatSessionId: null,
        sidebarWidthPx: 290,
        aiPanelWidthPx: 390,
        bottomPanelHeightPx: 240,
        updatedAt: Date.now(),
      }),
      saveWorkspaceLayout,
    });

    render(
      <Workspace
        project={makeProject()}
        profile={makeProfile()}
        llmConfig={null}
        onOpenProject={() => {}}
        onOpenSettings={() => {}}
        service={service}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Rust Cargo Tests')).toBeInTheDocument();
    });

    // Hydrated pixel dimensions from SQLite layout record
    expect(screen.getByLabelText('Primary Sidebar')).toHaveStyle({ width: '290px' });
    expect(screen.getByLabelText('AI Partner Panel')).toHaveStyle({ width: '390px' });

    fireEvent.click(screen.getByRole('button', { name: 'Run Rust Cargo Tests' }));

    await waitFor(() => {
      expect(runProjectTestSuite).toHaveBeenCalledWith(
        'proj-btc',
        '/home/dev/src/bitcoin',
        'Rust Cargo Tests',
        'cargo test'
      );
      expect(screen.getByRole('dialog', { name: 'Test Results' })).toBeInTheDocument();
    });

    const dialog = screen.getByRole('dialog', { name: 'Test Results' });
    expect(within(dialog).getByText('policy::tests::rejects_ai')).toBeInTheDocument();
    expect(within(dialog).getByText('28')).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Close test results' }));

    await waitFor(() => {
      expect(saveWorkspaceLayout).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: 'proj-btc',
          sidebarWidthPx: 290,
          aiPanelWidthPx: 390,
          bottomPanelHeightPx: 240,
        })
      );
    });
  });

  it('registers external MCP servers and discovers tools in Extensions view', async () => {
    localStorage.clear();
    let storedServers: Array<{
      id: string;
      name: string;
      transport: 'stdio' | 'http';
      commandOrUrl: string;
      argsJson: string;
      enabled: boolean;
      createdAt: number;
    }> = [];

    const saveMcpServer = vi.fn().mockImplementation(async (input) => {
      const created = {
        id: 'mcp-github',
        name: input.name,
        transport: input.transport,
        commandOrUrl: input.commandOrUrl,
        argsJson: input.argsJson,
        enabled: true,
        createdAt: Date.now(),
      };
      storedServers = [created];
      return created;
    });

    const listMcpTools = vi.fn().mockResolvedValue([
      {
        serverId: 'mcp-github',
        serverName: 'github',
        name: 'lookup_issue',
        description: 'Reads issue metadata',
        inputSchemaJson: '{}',
      },
    ]);

    const service = createWorkspaceService({
      listMcpServers: vi.fn().mockImplementation(async () => storedServers),
      saveMcpServer,
      listMcpTools,
    });

    render(
      <Workspace
        project={makeProject()}
        profile={makeProfile()}
        llmConfig={null}
        onOpenProject={() => {}}
        onOpenSettings={() => {}}
        service={service}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Extensions' }));
    expect(screen.getByText(/MCP HOST BRIDGE/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Add MCP Server' }));
    fireEvent.change(screen.getByLabelText('MCP Server Name'), {
      target: { value: 'github' },
    });
    fireEvent.change(screen.getByLabelText('MCP Command or URL'), {
      target: { value: 'http://127.0.0.1:8080/mcp' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save MCP Server' }));

    await waitFor(() => {
      expect(saveMcpServer).toHaveBeenCalledWith({
        name: 'github',
        transport: 'http',
        commandOrUrl: 'http://127.0.0.1:8080/mcp',
        argsJson: '[]',
      });
      expect(screen.getByText('lookup_issue')).toBeInTheDocument();
    });
  });
});
