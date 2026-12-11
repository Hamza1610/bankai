import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { useState } from 'react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  DEFAULT_APP_PREFERENCES,
  SettingsPage,
  SettingsService,
  SettingsTab,
} from '@/components/settings/SettingsPage';
import type { VerifiedLlmConfig } from '@/components/setup/Step3AiProvider';
import type { GitAccountProfile } from '@/features/git-providers';
import type {
  AppPreferencesRecord,
  GitAccountRecord,
  HostVerificationResult,
  LlmProviderRecord,
  LocalDataStatsRecord,
  VoicePackProgressEvent,
  VoicePackStatus,
} from '@/features/backend/types';

function createMemorySettingsService(initial?: {
  llms?: LlmProviderRecord[];
  gits?: GitAccountRecord[];
  prefs?: AppPreferencesRecord;
  stats?: LocalDataStatsRecord;
}): {
  service: SettingsService;
  calls: {
    saveLlm: Array<{ record: LlmProviderRecord; key: string }>;
    deleteLlm: string[];
    saveGit: Array<{ record: GitAccountRecord; token: string }>;
    deleteGit: string[];
    savePrefs: AppPreferencesRecord[];
    clearedHistory: number;
  };
} {
  let llms = [...(initial?.llms ?? [])];
  let gits = [...(initial?.gits ?? [])];
  let prefs: AppPreferencesRecord = { ...(initial?.prefs ?? DEFAULT_APP_PREFERENCES) };
  let stats: LocalDataStatsRecord = {
    ...(initial?.stats ?? {
      projectCount: 2,
      activityCount: 14,
      indexedFileCount: 120,
      indexedSymbolCount: 842,
      chatSessionCount: 3,
      chatMessageCount: 19,
    }),
  };

  const calls = {
    saveLlm: [] as Array<{ record: LlmProviderRecord; key: string }>,
    deleteLlm: [] as string[],
    saveGit: [] as Array<{ record: GitAccountRecord; token: string }>,
    deleteGit: [] as string[],
    savePrefs: [] as AppPreferencesRecord[],
    clearedHistory: 0,
  };

  const service: SettingsService = {
    listLlmProviders: async () => [...llms],
    saveLlmProvider: async (record, apiKey) => {
      const saved = { ...record, id: record.id || `${record.provider}-${Date.now()}` };
      llms = [saved, ...llms.filter((x) => x.provider !== saved.provider)];
      calls.saveLlm.push({ record: saved, key: apiKey });
      return saved;
    },
    deleteLlmProvider: async (providerId) => {
      llms = llms.filter((x) => x.id !== providerId);
      calls.deleteLlm.push(providerId);
    },
    listGitAccounts: async () => [...gits],
    saveGitAccount: async (record, token) => {
      gits = [record, ...gits.filter((x) => x.id !== record.id)];
      calls.saveGit.push({ record, token });
      return record;
    },
    deleteGitAccount: async (accountId) => {
      gits = gits.filter((x) => x.id !== accountId);
      calls.deleteGit.push(accountId);
    },
    getAppPreferences: async () => ({ ...prefs }),
    saveAppPreferences: async (nextPrefs) => {
      prefs = { ...nextPrefs };
      calls.savePrefs.push(prefs);
      return prefs;
    },
    getLocalDataStats: async () => ({ ...stats }),
    clearLocalHistory: async () => {
      calls.clearedHistory += 1;
      stats = {
        ...stats,
        activityCount: 0,
        indexedFileCount: 0,
        indexedSymbolCount: 0,
        chatSessionCount: 0,
        chatMessageCount: 0,
      };
    },
  };

  return { service, calls };
}

function SettingsHarness({
  initialTab = 'llm',
  service,
  initialLlm = null,
  initialGit = null,
  initialPrefs = DEFAULT_APP_PREFERENCES,
  onTryVoicePartner = vi.fn(),
  onBack = vi.fn(),
  verifyHostFn,
}: {
  initialTab?: SettingsTab;
  service: SettingsService;
  initialLlm?: VerifiedLlmConfig | null;
  initialGit?: GitAccountProfile | null;
  initialPrefs?: AppPreferencesRecord;
  onTryVoicePartner?: () => void;
  onBack?: () => void;
  verifyHostFn?: (instanceUrl: string, userAgent: string) => Promise<HostVerificationResult>;
}) {
  const [llm, setLlm] = useState<VerifiedLlmConfig | null>(initialLlm);
  const [git, setGit] = useState<GitAccountProfile | null>(initialGit);
  const [prefs, setPrefs] = useState<AppPreferencesRecord>(initialPrefs);

  return (
    <SettingsPage
      initialTab={initialTab}
      activeLlmConfig={llm}
      connectedGitAccount={git}
      preferences={prefs}
      onBack={onBack}
      onTryVoicePartner={onTryVoicePartner}
      onLlmConfigUpdated={setLlm}
      onGitAccountUpdated={setGit}
      onPreferencesUpdated={setPrefs}
      service={service}
      verifyHostFn={verifyHostFn}
    />
  );
}

describe('SettingsPage (6-tab Settings UI & Real APIs)', () => {
  let mockServer: http.Server;
  let baseUrl = '';
  let forgejoHostCleared = false;

  beforeAll(async () => {
    mockServer = http.createServer((req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Headers', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      res.setHeader('Content-Type', 'application/json');

      // Gemini /models endpoint
      if (req.url === '/v1beta/models') {
        if (req.headers['x-goog-api-key'] !== 'AIza-live-gemini-valid') {
          res.statusCode = 400;
          res.end(
            JSON.stringify({
              error: { message: 'API key not valid.', details: [{ reason: 'API_KEY_INVALID' }] },
            })
          );
          return;
        }
        res.statusCode = 200;
        res.end(
          JSON.stringify({
            models: [
              {
                name: 'models/gemini-2.5-flash',
                displayName: 'Gemini 2.5 Flash',
                supportedGenerationMethods: ['generateContent'],
              },
              {
                name: 'models/gemini-2.5-pro',
                displayName: 'Gemini 2.5 Pro',
                supportedGenerationMethods: ['generateContent'],
              },
            ],
          })
        );
        return;
      }

      // OpenAI /models endpoint
      if (req.url === '/v1/models') {
        if (req.headers.authorization !== 'Bearer sk-live-openai-valid') {
          res.statusCode = 401;
          res.end(JSON.stringify({ error: { message: 'Invalid OpenAI API key' } }));
          return;
        }
        res.statusCode = 200;
        res.end(
          JSON.stringify({
            data: [
              { id: 'gpt-4o-realtime-preview', object: 'model' },
              { id: 'gpt-4o', object: 'model' },
            ],
          })
        );
        return;
      }

      // GitLab /api/v4/user endpoint
      if (req.url === '/api/v4/user') {
        if (req.headers['private-token'] !== 'glpat-valid-token') {
          res.statusCode = 401;
          res.end(JSON.stringify({ message: '401 Unauthorized' }));
          return;
        }
        res.statusCode = 200;
        res.end(
          JSON.stringify({
            username: 'satoshi-gl',
            name: 'Satoshi Nakamoto',
            email: 'satoshi@example.org',
          })
        );
        return;
      }

      if (req.url === '/api/v4/personal_access_tokens/self') {
        res.statusCode = 200;
        res.end(JSON.stringify({ scopes: ['read_api', 'read_repository'] }));
        return;
      }

      // Forgejo / Gitea /api/v1/user endpoint
      if (req.url === '/api/v1/user') {
        if (req.headers.authorization === 'token fjo-bot-gate' && !forgejoHostCleared) {
          res.statusCode = 403;
          res.setHeader('Content-Type', 'text/html');
          res.end('<html><title>Just a moment… we need to verify you’re human</title></html>');
          return;
        }
        if (
          req.headers.authorization !== 'token fjo-valid-secret' &&
          !(req.headers.authorization === 'token fjo-bot-gate' && forgejoHostCleared)
        ) {
          res.statusCode = 401;
          res.end(
            JSON.stringify({
              message:
                'token is malformed: token contains an invalid number of segments access token does not exist [sha: deadbeef] task with token "raw-secret-leaked": resource does not exist parse JWT error',
            })
          );
          return;
        }
        res.statusCode = 200;
        res.end(
          JSON.stringify({
            username: 'test-forgejo-user',
            full_name: 'Test Contributor',
            email: 'contributor@example.invalid',
          })
        );
        return;
      }

      res.statusCode = 404;
      res.end(JSON.stringify({ error: 'Not found' }));
    });

    await new Promise<void>((resolve) => {
      mockServer.listen(0, '127.0.0.1', () => {
        const addr = mockServer.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => mockServer.close(() => resolve()));
  });

  it('uses Bankai branding (never OSCE) and handles Back button', () => {
    const { service } = createMemorySettingsService();
    const onBack = vi.fn();
    render(<SettingsHarness service={service} onBack={onBack} />);

    expect(screen.getByText('Bankai')).toBeInTheDocument();
    expect(screen.queryByText(/\bOSCE\b/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Back to workspace/i }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('verifies live OpenAI models against HTTP endpoint, saves config, and supports disconnect', async () => {
    const { service, calls } = createMemorySettingsService();
    render(<SettingsHarness initialTab="llm" service={service} />);

    const openAiHeading = screen.getByRole('heading', { name: 'OpenAI' });
    const openAiCard = openAiHeading.closest('div')?.parentElement as HTMLElement;
    fireEvent.click(within(openAiCard).getByRole('button', { name: 'Add' }));

    const dialog = screen.getByRole('dialog', { name: /Configure LLM Provider/i });
    const endpointInput = within(dialog).getByLabelText(/^Endpoint URL$/i);
    const keyInput = within(dialog).getByLabelText(/^API Key$/i);

    fireEvent.change(endpointInput, { target: { value: `${baseUrl}/v1` } });
    fireEvent.change(keyInput, { target: { value: 'sk-wrong-key' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /Verify & Fetch Models/i }));

    await waitFor(() => {
      expect(within(dialog).getByRole('alert')).toBeInTheDocument();
    });

    fireEvent.change(keyInput, { target: { value: 'sk-live-openai-valid' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /Verify & Fetch Models/i }));

    const modelSelect = await within(dialog).findByLabelText(/Select verified LLM model/i);
    expect(modelSelect).toBeInTheDocument();
    expect(within(modelSelect).getByRole('option', { name: /gpt-4o-realtime-preview/i })).toBeInTheDocument();

    fireEvent.change(modelSelect, { target: { value: 'gpt-4o' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /^Save$/i }));

    await waitFor(() => {
      expect(calls.saveLlm).toHaveLength(1);
      expect(calls.saveLlm[0].record.selectedModel).toBe('gpt-4o');
      expect(calls.saveLlm[0].key).toBe('sk-live-openai-valid');
    });

    // Card updates from Add -> Edit and displays Connected
    const updatedCard = screen.getByRole('heading', { name: 'OpenAI' }).closest('div')?.parentElement as HTMLElement;
    expect(within(updatedCard).getByText('Connected')).toBeInTheDocument();
    fireEvent.click(within(updatedCard).getByRole('button', { name: 'Edit' }));

    const editDialog = screen.getByRole('dialog', { name: /Configure LLM Provider/i });
    fireEvent.click(within(editDialog).getByRole('button', { name: /Disconnect/i }));

    await waitFor(() => {
      expect(calls.deleteLlm).toHaveLength(1);
    });
  });

  it('connects a real GitLab account via AccessTokenModal, opens permissions review, and disconnects', async () => {
    const { service, calls } = createMemorySettingsService();
    render(<SettingsHarness initialTab="accounts" service={service} />);

    // Open Repository permissions modal
    fireEvent.click(screen.getByRole('button', { name: /Review access/i }));
    const permDialog = screen.getByRole('dialog', { name: /Repository permissions/i });
    expect(within(permDialog).getByText(/AES-256-GCM/i)).toBeInTheDocument();
    expect(screen.queryByText(/\bOSCE\b/)).not.toBeInTheDocument();
    fireEvent.click(within(permDialog).getByRole('button'));

    // Connect GitLab against live node:http server (username auto-detected from token)
    const gitlabCard = screen.getByRole('heading', { name: 'GitLab' }).closest('div')?.parentElement as HTMLElement;
    fireEvent.click(within(gitlabCard).getByRole('button', { name: 'Connect' }));

    fireEvent.change(screen.getByPlaceholderText(/https:\/\/gitlab\.com/i), {
      target: { value: baseUrl },
    });
    fireEvent.change(screen.getByPlaceholderText(/Paste your personal access token/i), {
      target: { value: 'bad-token' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Connect account/i }));

    await waitFor(() => {
      expect(screen.getByText(/401|Invalid|Unauthorized|failed/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByPlaceholderText(/Paste your personal access token/i), {
      target: { value: 'glpat-valid-token' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Connect account/i }));

    await waitFor(() => {
      expect(calls.saveGit).toHaveLength(1);
      expect(calls.saveGit[0].record.username).toBe('satoshi-gl');
    });

    const connectedCard = screen.getByRole('heading', { name: 'GitLab' }).closest('div')?.parentElement as HTMLElement;
    expect(within(connectedCard).getByText(/@satoshi-gl/)).toBeInTheDocument();

    fireEvent.click(within(connectedCard).getByRole('button', { name: 'Manage' }));
    const manageDialog = screen.getByRole('dialog', { name: /Manage Git Account/i });
    fireEvent.click(within(manageDialog).getByRole('button', { name: /Disconnect Account/i }));

    await waitFor(() => {
      expect(calls.deleteGit).toEqual(['gitlab_satoshi-gl']);
    });
  });

  it('uses settings mode in AccessTokenModal for Forgejo, sanitizes errors, and recovers via browser verification', async () => {
    const { service, calls } = createMemorySettingsService();
    forgejoHostCleared = false;
    const verifyHostFn = vi.fn(async (url: string): Promise<HostVerificationResult> => {
      forgejoHostCleared = true;
      return { verified: true, origin: url, cookieCount: 1 };
    });

    render(<SettingsHarness initialTab="accounts" service={service} verifyHostFn={verifyHostFn} />);

    const forgejoCard = screen
      .getByRole('heading', { name: /Forgejo \/ Gitea/i })
      .closest('div')?.parentElement as HTMLElement;
    fireEvent.click(within(forgejoCard).getByRole('button', { name: 'Connect' }));

    // Settings chrome instead of Setup wizard chrome
    expect(screen.getByText('SETTINGS / ACCOUNTS')).toBeInTheDocument();
    expect(screen.queryByText(/Step 2 of 4/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Use OAuth instead/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Back to settings/i })).toBeInTheDocument();

    // Point at local test server and test sanitized Forgejo error
    const urlInput = screen.getByPlaceholderText(/https:\/\/codeberg\.org/i) as HTMLInputElement;
    fireEvent.change(urlInput, { target: { value: baseUrl } });
    fireEvent.change(screen.getByPlaceholderText(/Paste your personal access token/i), {
      target: { value: 'raw-secret-leaked' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Connect account/i }));

    await waitFor(() => {
      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent(/Authentication rejected by this server/i);
      expect(alert).not.toHaveTextContent(/raw-secret-leaked/i);
      expect(alert).not.toHaveTextContent(/invalid number of segments/i);
    });

    // HTML 403 anti-bot challenge is reported distinctly instead of "Invalid token"
    fireEvent.change(screen.getByPlaceholderText(/Paste your personal access token/i), {
      target: { value: 'fjo-bot-gate' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Connect account/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        /HTTP 403 anti-bot \/ human-verification check/i
      );
    });

    // Click "Verify in Browser Window & Retry" -> clears challenge and auto-retries connect cleanly
    fireEvent.click(screen.getByRole('button', { name: /Verify in Browser Window & Retry/i }));

    await waitFor(() => {
      expect(verifyHostFn).toHaveBeenCalledTimes(1);
      expect(calls.saveGit).toHaveLength(1);
      expect(calls.saveGit[0].record.provider).toBe('forgejo');
      expect(calls.saveGit[0].record.username).toBe('test-forgejo-user');
    });

    const connectedForgejo = screen
      .getByRole('heading', { name: /Forgejo \/ Gitea/i })
      .closest('div')?.parentElement as HTMLElement;
    expect(within(connectedForgejo).getByText(/@test-forgejo-user/)).toBeInTheDocument();
  });

  it('updates Voice Partner style, activation shortcut, and triggers Try Voice Partner', async () => {
    const { service, calls } = createMemorySettingsService();
    const onTryVoice = vi.fn();
    render(
      <SettingsHarness initialTab="voice" service={service} onTryVoicePartner={onTryVoice} />
    );

    const styleCard = screen.getByRole('heading', { name: 'Partner styles' }).closest('div')?.parentElement as HTMLElement;
    fireEvent.click(within(styleCard).getByRole('button', { name: 'Choose' }));
    fireEvent.click(screen.getByRole('button', { name: /critical mode/i }));

    await waitFor(() => {
      expect(calls.savePrefs.some((p) => p.partnerDefaultMode === 'critical')).toBe(true);
    });

    const voiceModeSelect = screen.getByLabelText('Voice mode preference') as HTMLSelectElement;
    fireEvent.change(voiceModeSelect, { target: { value: 'push-to-talk' } });
    expect(localStorage.getItem('bankai.voiceMode')).toBe('push-to-talk');
    await waitFor(() => {
      expect(calls.savePrefs.some((p) => p.voiceGuidanceEnabled === true)).toBe(true);
    });
    localStorage.removeItem('bankai.voiceMode');

    const shortcutCard = screen.getByRole('heading', { name: 'Activation shortcut' }).closest('div')?.parentElement as HTMLElement;
    fireEvent.click(within(shortcutCard).getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Alt + M' }));

    await waitFor(() => {
      expect(calls.savePrefs.some((p) => p.pushToTalkShortcut === 'Alt + M')).toBe(true);
    });

    fireEvent.click(screen.getByRole('button', { name: /Try Voice Partner/i }));
    expect(onTryVoice).toHaveBeenCalledTimes(1);
  });

  it('switches Appearance theme, font size with live Preview update, and density', async () => {
    const { service, calls } = createMemorySettingsService();
    render(<SettingsHarness initialTab="appearance" service={service} />);

    fireEvent.click(screen.getByRole('button', { name: 'light' }));
    await waitFor(() => {
      expect(calls.savePrefs.some((p) => p.theme === 'light')).toBe(true);
    });

    const fontCard = screen.getByRole('heading', { name: 'Editor font size' }).closest('div')?.parentElement?.parentElement as HTMLElement;
    fireEvent.click(within(fontCard).getByRole('button', { name: 'Change' }));
    fireEvent.click(within(fontCard).getByRole('button', { name: '16 px' }));

    await waitFor(() => {
      const preview = screen.getByText(/CalculatePackageFee/);
      expect(preview).toHaveStyle({ fontSize: '16px' });
    });

    const densityCard = screen.getByRole('heading', { name: 'Interface density' }).closest('div')?.parentElement as HTMLElement;
    fireEvent.click(within(densityCard).getByRole('button', { name: 'Change' }));

    await waitFor(() => {
      expect(calls.savePrefs.some((p) => p.interfaceDensity === 'compact')).toBe(true);
    });

    fireEvent.click(screen.getByRole('button', { name: '90%' }));
    expect(localStorage.getItem('bankai.uiScale')).toBe('0.9');
    fireEvent.click(screen.getByRole('button', { name: '100%' }));
    localStorage.removeItem('bankai.uiScale');
  });

  it('filters, rebinds, and resets Keybindings', async () => {
    const { service, calls } = createMemorySettingsService();
    render(<SettingsHarness initialTab="keybindings" service={service} />);

    const searchInput = screen.getByPlaceholderText(/Search keybindings/i);
    fireEvent.change(searchInput, { target: { value: 'Quick open' } });

    expect(screen.getByText('Quick open')).toBeInTheDocument();
    expect(screen.queryByText('Open project')).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('Quick open'));
    expect(screen.getByText(/Press new key combo/i)).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });

    await waitFor(() => {
      expect(screen.getByText('Ctrl + K')).toBeInTheDocument();
      expect(calls.savePrefs.at(-1)?.keybindingsJson).toContain('"quick-open":"Ctrl + K"');
    });

    fireEvent.click(screen.getByRole('button', { name: /Reset to defaults/i }));
    await waitFor(() => {
      expect(calls.savePrefs.at(-1)?.keybindingsJson).toBe('{}');
      expect(screen.getByText('Ctrl + P')).toBeInTheDocument();
    });
  });

  it('shows local SQLite stats and clears local history with confirmation', async () => {
    const { service, calls } = createMemorySettingsService();
    render(<SettingsHarness initialTab="privacy" service={service} />);

    const localCard = screen.getByRole('heading', { name: 'Local data' }).closest('div')?.parentElement as HTMLElement;
    fireEvent.click(within(localCard).getByRole('button', { name: 'Manage' }));

    const statsDialog = await screen.findByRole('dialog', { name: /Privacy details/i });
    expect(within(statsDialog).getByText(/Indexed AST symbols: 842/i)).toBeInTheDocument();
    fireEvent.click(within(statsDialog).getByRole('button'));

    fireEvent.click(screen.getByRole('button', { name: /Clear local history\.\.\./i }));
    const confirmDialog = screen.getByRole('dialog', {
      name: /Clear local history confirmation/i,
    });
    expect(within(confirmDialog).getByText(/never deleted/i)).toBeInTheDocument();

    fireEvent.click(within(confirmDialog).getByRole('button', { name: /Confirm Clear History/i }));

    await waitFor(() => {
      expect(calls.clearedHistory).toBe(1);
    });
  });

  it('enumerates and saves both audioinput and audiooutput devices in Voice Partner settings (Stage 5.4a)', async () => {
    const fakeDevices = [
      { kind: 'audioinput', deviceId: 'mic-1', label: 'Shure MV7' },
      { kind: 'audiooutput', deviceId: 'spk-1', label: 'AirPods Pro' },
    ] as MediaDeviceInfo[];
    vi.stubGlobal('navigator', {
      ...globalThis.navigator,
      mediaDevices: {
        enumerateDevices: vi.fn().mockResolvedValue(fakeDevices),
      },
    });

    try {
      const { service, calls } = createMemorySettingsService();
      render(<SettingsHarness initialTab="voice" service={service} />);

      const audioCard = screen
        .getByRole('heading', { name: 'Audio devices & voice mode' })
        .closest('div')?.parentElement as HTMLElement;
      fireEvent.click(within(audioCard).getByRole('button', { name: 'Configure' }));

      const dialog = await screen.findByRole('dialog', { name: 'Audio devices' });
      expect(within(dialog).getByText(/Input device \(Microphone\)/i)).toBeInTheDocument();
      expect(within(dialog).getByText(/Output device \(Speaker \/ Headphones\)/i)).toBeInTheDocument();

      fireEvent.click(await within(dialog).findByRole('button', { name: 'Shure MV7' }));
      fireEvent.click(within(dialog).getByRole('button', { name: 'AirPods Pro' }));

      await waitFor(() => {
        expect(calls.savePrefs.some((p) => p.audioInputDevice === 'Shure MV7')).toBe(true);
        expect(calls.savePrefs.some((p) => p.audioOutputDevice === 'AirPods Pro')).toBe(true);
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('manages Local Neural Voice Pack download, progress display, and removal in Voice Partner settings (Stage 5.4b)', async () => {
    let vpStatus: VoicePackStatus = {
      status: 'missing',
      rootDir: '/home/user/.local/share/bankai/models/voice',
      totalBytes: 0,
      downloadedFiles: 0,
      requiredFiles: 12,
      missingFiles: ['piper/en_US-lessac-medium.onnx'],
      errorMessage: null,
    };
    let progressCb: ((ev: VoicePackProgressEvent) => void) | null = null;
    const onVoicePackStatusChange = vi.fn();

    const { service } = createMemorySettingsService();
    const extendedService: SettingsService = {
      ...service,
      getVoicePackStatus: vi.fn().mockImplementation(async () => vpStatus),
      onVoicePackProgress: vi.fn().mockImplementation(async (cb) => {
        progressCb = cb;
        return () => {
          progressCb = null;
        };
      }),
      downloadVoicePack: vi.fn().mockImplementation(async () => {
        progressCb?.({
          currentFile: 'piper/en_US-lessac-medium.onnx',
          filesCompleted: 2,
          totalFiles: 12,
          bytesDownloaded: 63_000_000,
          totalBytes: 180_000_000,
          status: 'downloading',
        });
        vpStatus = {
          status: 'ready',
          rootDir: vpStatus.rootDir,
          totalBytes: 180 * 1024 * 1024,
          downloadedFiles: 12,
          requiredFiles: 12,
          missingFiles: [],
          errorMessage: null,
        };
        return vpStatus;
      }),
      deleteVoicePack: vi.fn().mockImplementation(async () => {
        vpStatus = {
          status: 'missing',
          rootDir: vpStatus.rootDir,
          totalBytes: 0,
          downloadedFiles: 0,
          requiredFiles: 12,
          missingFiles: ['piper/en_US-lessac-medium.onnx'],
          errorMessage: null,
        };
      }),
    };

    render(
      <SettingsPage
        initialTab="voice"
        activeLlmConfig={null}
        connectedGitAccount={null}
        preferences={DEFAULT_APP_PREFERENCES}
        onBack={() => {}}
        onTryVoicePartner={() => {}}
        onLlmConfigUpdated={() => {}}
        onGitAccountUpdated={() => {}}
        onPreferencesUpdated={() => {}}
        onVoicePackStatusChange={onVoicePackStatusChange}
        service={extendedService}
      />
    );

    expect(
      await screen.findByText(/Not downloaded \(using browser speech fallback\)/i)
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Download Voice Pack' }));

    await waitFor(() => {
      expect(screen.getByText(/Ready \(Piper \+ Whisper · 180\.0 MB\)/i)).toBeInTheDocument();
    });
    expect(onVoicePackStatusChange).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'ready', downloadedFiles: 12 })
    );

    fireEvent.click(screen.getByRole('button', { name: 'Remove pack' }));
    await waitFor(() => {
      expect(
        screen.getByText(/Not downloaded \(using browser speech fallback\)/i)
      ).toBeInTheDocument();
    });

    // Verifies Settings diagnostic mic button reports missing capture cleanly
    fireEvent.click(screen.getByRole('button', { name: 'Test Microphone' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Audio capture API is unavailable/i);
  });

  it('switches the Active default LLM provider with one click when multiple providers exist', async () => {
    const { service } = createMemorySettingsService({
      llms: [
        {
          id: 'llm-openai',
          provider: 'openai',
          endpointUrl: 'https://api.openai.com/v1',
          selectedModel: 'gpt-4o',
          explanationModel: 'gpt-4o',
          voicePartnerMode: 'Speech bridge',
          voiceSupported: false,
          secretRef: null,
          isDefault: true,
          lastVerifiedAt: Date.now() - 1000,
        },
        {
          id: 'llm-ollama',
          provider: 'ollama',
          endpointUrl: 'http://localhost:11434',
          selectedModel: 'qwen2.5-coder:7b',
          explanationModel: 'qwen2.5-coder:7b',
          voicePartnerMode: 'Local Whisper / Piper',
          voiceSupported: false,
          secretRef: null,
          isDefault: false,
          lastVerifiedAt: Date.now(),
        },
      ],
    });

    render(
      <SettingsHarness
        initialTab="llm"
        service={service}
        initialLlm={{
          provider: 'openai',
          endpointUrl: 'https://api.openai.com/v1',
          apiKey: 'dummy',
          selectedModel: 'gpt-4o',
          explanationModel: 'gpt-4o',
          voicePartnerMode: 'Speech bridge',
          voiceSupported: false,
        }}
      />
    );

    const activateBtn = await screen.findByRole('button', { name: 'Set Active' });
    fireEvent.click(activateBtn);

    await waitFor(() => {
      expect(screen.getByText(/Active LLM switched to ollama \(qwen2\.5-coder:7b\)/i)).toBeInTheDocument();
    });
  });

  it('verifies and saves Google (Gemini) models against live /v1beta/models endpoint', async () => {
    const { service, calls } = createMemorySettingsService();
    render(<SettingsHarness initialTab="llm" service={service} />);

    const geminiHeading = screen.getByRole('heading', { name: 'Google (Gemini)' });
    const geminiCard = geminiHeading.closest('div')?.parentElement as HTMLElement;
    fireEvent.click(within(geminiCard).getByRole('button', { name: 'Add' }));

    const dialog = screen.getByRole('dialog', { name: /Configure LLM Provider/i });
    fireEvent.change(within(dialog).getByLabelText(/^Endpoint URL$/i), {
      target: { value: `${baseUrl}/v1beta` },
    });
    fireEvent.change(within(dialog).getByLabelText(/^API Key$/i), {
      target: { value: 'AIza-live-gemini-valid' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: /Verify & Fetch Models/i }));

    const modelSelect = await within(dialog).findByLabelText(/Select verified LLM model/i);
    expect(within(modelSelect).getByRole('option', { name: /Gemini 2\.5 Flash/i })).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: /^Save$/i }));
    await waitFor(() => {
      expect(calls.saveLlm).toHaveLength(1);
      expect(calls.saveLlm[0].record.provider).toBe('gemini');
      expect(calls.saveLlm[0].record.selectedModel).toBe('gemini-2.5-flash');
    });
  });

  it('auto-verifies on direct Save in Configure Gemini modal and renders black error text in light theme', async () => {
    const lightPrefs: AppPreferencesRecord = {
      ...DEFAULT_APP_PREFERENCES,
      theme: 'light',
    };
    const { service, calls } = createMemorySettingsService({ prefs: lightPrefs });
    render(<SettingsHarness initialTab="llm" service={service} initialPrefs={lightPrefs} />);

    const geminiHeading = screen.getByRole('heading', { name: 'Google (Gemini)' });
    const geminiCard = geminiHeading.closest('div')?.parentElement as HTMLElement;
    fireEvent.click(within(geminiCard).getByRole('button', { name: 'Add' }));

    const dialog = screen.getByRole('dialog', { name: /Configure LLM Provider/i });
    fireEvent.change(within(dialog).getByLabelText(/^Endpoint URL$/i), {
      target: { value: `${baseUrl}/v1beta` },
    });
    fireEvent.change(within(dialog).getByLabelText(/^API Key$/i), {
      target: { value: 'AIza-wrong-key' },
    });

    // Click Save directly without clicking Verify first -> displays readable black error in light theme
    fireEvent.click(within(dialog).getByRole('button', { name: /^Save$/i }));
    const alert = await within(dialog).findByRole('alert');
    expect(alert.className).toContain('text-black');

    // Fix key, verify dropdown has dark text in light theme, and test Save
    fireEvent.change(within(dialog).getByLabelText(/^API Key$/i), {
      target: { value: 'AIza-live-gemini-valid' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: /Verify & Fetch Models/i }));
    const modelSelect = await within(dialog).findByLabelText(/Select verified LLM model/i);
    expect(modelSelect.className).toContain('text-black');
    expect(modelSelect.className).toContain('appearance-none');

    fireEvent.click(within(dialog).getByRole('button', { name: /^Save$/i }));

    await waitFor(() => {
      expect(calls.saveLlm).toHaveLength(1);
      expect(calls.saveLlm[0].record.provider).toBe('gemini');
      expect(calls.saveLlm[0].record.selectedModel).toBe('gemini-2.5-flash');
      expect(screen.queryByRole('dialog', { name: /Configure LLM Provider/i })).not.toBeInTheDocument();
    });
  });
});
