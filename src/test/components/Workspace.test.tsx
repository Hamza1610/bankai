import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { Workspace, WorkspaceService } from '@/components/workspace/Workspace';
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
});
