import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { ProjectLauncher, LauncherService } from '@/components/launcher/ProjectLauncher';
import { formatRelativeTime } from '@/features/backend/relativeTime';
import type {
  ActivityRecord,
  DirectoryListing,
  GitEnvironmentInfo,
  ProjectRecord,
} from '@/features/backend/types';

function makeProject(overrides: Partial<ProjectRecord> = {}): ProjectRecord {
  const now = Date.now();
  return {
    id: 'proj-1',
    name: 'bitcoin/bitcoin',
    localPath: '/home/dev/src/bitcoin',
    remoteUrl: 'https://github.com/bitcoin/bitcoin.git',
    provider: 'github',
    isGitRepo: true,
    activeBranch: 'master',
    status: 'ready',
    isActive: true,
    astSymbolCount: 3420,
    lastOpenedAt: now - 2 * 60 * 60 * 1000,
    createdAt: now - 7 * 24 * 60 * 60 * 1000,
    ...overrides,
  };
}

function makeActivity(overrides: Partial<ActivityRecord> = {}): ActivityRecord {
  return {
    id: 'act-1',
    projectId: 'proj-1',
    eventType: 'indexed',
    title: 'Indexed bitcoin/bitcoin',
    subtitle: '3,420 AST symbols parsed',
    tone: 'neutral',
    createdAt: Date.now() - 2 * 60 * 60 * 1000,
    ...overrides,
  };
}

const defaultGitEnv: GitEnvironmentInfo = {
  gitInstalled: true,
  gitVersion: 'git version 2.43.0',
  userName: 'satoshi',
  userEmail: 'satoshi@bitcoin.org',
  credentialHelper: 'store',
  connectedProviders: ['forgejo (https://git.internal.dev)'],
};

function createService(overrides: Partial<LauncherService> = {}): LauncherService {
  return {
    listRecentProjects: vi.fn().mockResolvedValue([]),
    listRecentActivities: vi.fn().mockResolvedValue([]),
    pickDirectory: vi.fn().mockResolvedValue(null),
    openLocalProject: vi.fn().mockResolvedValue(makeProject()),
    cloneRepository: vi.fn().mockResolvedValue(makeProject()),
    removeProject: vi.fn().mockResolvedValue(undefined),
    getHomeDir: vi.fn().mockResolvedValue('/home/dev'),
    detectGitEnvironment: vi.fn().mockResolvedValue(defaultGitEnv),
    ...overrides,
  };
}

describe('ProjectLauncher & Relative Time (Phase 2)', () => {
  it('formats relative timestamps accurately', () => {
    const base = 1_700_000_000_000;
    expect(formatRelativeTime(base - 15_000, base)).toBe('just now');
    expect(formatRelativeTime(base - 5 * 60_000, base)).toBe('5m ago');
    expect(formatRelativeTime(base - 2 * 3_600_000, base)).toBe('2h ago');
    expect(formatRelativeTime(base - 25 * 3_600_000, base)).toBe('yesterday');
    expect(formatRelativeTime(base - 3 * 24 * 3_600_000, base)).toBe('3 days ago');
  });

  it('renders clean empty state with Bankai branding when SQLite has no projects or activities', async () => {
    const service = createService();
    render(
      <ProjectLauncher
        onLaunchProject={() => {}}
        service={service}
      />
    );

    await waitFor(() => {
      expect(screen.getByText(/No recent repositories yet/i)).toBeInTheDocument();
    });

    expect(screen.getByText('PROJECT LAUNCHER')).toBeInTheDocument();
    expect(screen.getByText('Open Source Contribution Environment')).toBeInTheDocument();
    expect(screen.getByText('git version 2.43.0')).toBeInTheDocument();
    expect(screen.queryByText(/Launch bitcoin\/bitcoin/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/3,420 AST symbols parsed/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/STEP 4 OF 4/i)).not.toBeInTheDocument();
  });

  it('renders saved SQLite recents and clickable activities that navigate directly to projects or settings', async () => {
    const proj1 = makeProject();
    const actTests = makeActivity({
      id: 'act-test',
      eventType: 'tests_run',
      title: 'Ran test_bitcoin fee_tests',
      subtitle: '12 test cases passed',
      tone: 'success',
      createdAt: Date.now() - 3 * 24 * 60 * 60 * 1000,
    });
    const actGit = makeActivity({
      id: 'act-git',
      projectId: null,
      eventType: 'git_connected',
      title: 'Connected forgejo account',
      subtitle: '@dev verified',
      tone: 'success',
    });

    const service = createService({
      listRecentProjects: vi.fn().mockResolvedValue([proj1]),
      listRecentActivities: vi.fn().mockResolvedValue([actTests, actGit]),
      openLocalProject: vi.fn().mockResolvedValue(proj1),
    });

    const onLaunchProject = vi.fn();
    const onOpenSettings = vi.fn();

    render(
      <ProjectLauncher
        onLaunchProject={onLaunchProject}
        onOpenSettings={onOpenSettings}
        service={service}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Ran test_bitcoin fee_tests')).toBeInTheDocument();
    });

    // Clicking test run activity opens that project directly on the Testing tab
    fireEvent.click(screen.getByRole('button', { name: /Ran test_bitcoin fee_tests/i }));
    await waitFor(() => {
      expect(onLaunchProject).toHaveBeenCalledWith(proj1, 'testing');
    });

    // Clicking git_connected activity opens Settings modal
    fireEvent.click(screen.getByRole('button', { name: /Connected forgejo account/i }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });

  it('opens local folder on left-click/right-click and falls back to unrestricted FolderPickerModal', async () => {
    const openedProject = makeProject({ id: 'opened-1', name: 'external-repo', localPath: '/opt/repos/external-repo' });
    const listing: DirectoryListing = {
      currentPath: '/home/dev',
      parentPath: '/home',
      entries: [
        { name: 'external-repo', fullPath: '/home/dev/external-repo', isGitRepo: true },
      ],
    };

    const service = createService({
      pickDirectory: vi
        .fn()
        .mockResolvedValueOnce('/opt/repos/external-repo')
        .mockRejectedValueOnce(new Error('Native GTK dialog unavailable')),
      listDirectory: vi.fn().mockResolvedValue(listing),
      openLocalProject: vi.fn().mockResolvedValue(openedProject),
    });
    const onLaunchProject = vi.fn();

    render(
      <ProjectLauncher
        onLaunchProject={onLaunchProject}
        service={service}
      />
    );

    await waitFor(() => {
      expect(screen.getByText(/No recent repositories yet/i)).toBeInTheDocument();
    });

    const openBtn = screen.getByRole('button', { name: /Open local folder/i });
    fireEvent.click(openBtn);

    await waitFor(() => {
      expect(onLaunchProject).toHaveBeenCalledWith(openedProject);
    });

    // Right-click triggers fallback directory browser when native dialog fails
    fireEvent.contextMenu(openBtn);
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: /Open Local Folder/i })).toBeInTheDocument();
    });
    expect(screen.getByText('external-repo')).toBeInTheDocument();
    expect(screen.getByText('Git repo')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Use This Folder/i }));
    await waitFor(() => {
      expect(service.openLocalProject).toHaveBeenCalledWith('/home/dev');
    });
  });

  it('auto-fills destination outside Bankai and detects Forgejo / Gitea host on Clone', async () => {
    const clonedProj = makeProject({
      id: 'cloned-forgejo',
      name: 'team/core',
      localPath: '/home/dev/projects/core',
      provider: 'forgejo',
    });
    const cloneMock = vi.fn().mockResolvedValue(clonedProj);

    const service = createService({
      cloneRepository: cloneMock,
    });
    const onLaunchProject = vi.fn();

    render(
      <ProjectLauncher
        onLaunchProject={onLaunchProject}
        service={service}
      />
    );

    await waitFor(() => {
      expect(screen.getByText(/No recent repositories yet/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Clone repository from URL/i }));

    fireEvent.change(screen.getByLabelText(/REPOSITORY URL/i), {
      target: { value: 'https://git.internal.dev/team/core.git' },
    });

    // Auto-populated destination under homeDir (never trapped in Bankai repo) & provider detected via connected accounts
    expect(screen.getByLabelText(/DESTINATION FOLDER/i)).toHaveValue('/home/dev/projects/core');
    expect((screen.getByLabelText(/GIT FORGE \/ PROVIDER/i) as HTMLSelectElement).value).toBe('forgejo');

    fireEvent.click(screen.getByRole('button', { name: /Clone & Open/i }));

    await waitFor(() => {
      expect(cloneMock).toHaveBeenCalledWith(
        'https://git.internal.dev/team/core.git',
        '/home/dev/projects/core',
        undefined,
        'forgejo'
      );
      expect(onLaunchProject).toHaveBeenCalledWith(clonedProj);
    });
  });

  it('blocks launching missing projects and supports removing stale recents', async () => {
    const missingProj = makeProject({
      id: 'proj-missing',
      name: 'deleted/repo',
      localPath: '/tmp/deleted',
      status: 'missing',
      isActive: false,
    });

    const removeMock = vi.fn().mockResolvedValue(undefined);
    const listMock = vi
      .fn()
      .mockResolvedValueOnce([missingProj])
      .mockResolvedValueOnce([]);

    const service = createService({
      listRecentProjects: listMock,
      removeProject: removeMock,
    });
    const onLaunchProject = vi.fn();

    render(
      <ProjectLauncher
        onLaunchProject={onLaunchProject}
        service={service}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('deleted/repo')).toBeInTheDocument();
    });
    expect(screen.getByText('Missing')).toBeInTheDocument();

    fireEvent.click(screen.getByText('deleted/repo'));
    expect(screen.getByRole('alert')).toHaveTextContent(/Folder not found on disk/i);
    expect(onLaunchProject).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Remove deleted\/repo/i }));
    await waitFor(() => {
      expect(removeMock).toHaveBeenCalledWith('proj-missing');
      expect(screen.getByText(/No recent repositories yet/i)).toBeInTheDocument();
    });
  });
});
