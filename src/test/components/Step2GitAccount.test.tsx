import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import http from 'http';
import { Step2GitAccount } from '@/components/setup/Step2GitAccount';

async function startLocalGitApiServer(
  handler: (req: http.IncomingMessage, res: http.ServerResponse) => void
) {
  const server = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Expose-Headers', 'x-oauth-scopes');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    handler(req, res);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address() as { port: number };
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function getClosedGitPortUrl() {
  const server = http.createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address() as { port: number };
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return `http://127.0.0.1:${address.port}`;
}

describe('Step2GitAccount PAT Verification UI (Real HTTP Integration Tests)', () => {
  it('blocks empty token submission before contacting server', () => {
    const onNext = vi.fn();
    const onAccountConnected = vi.fn();
    render(
      <Step2GitAccount
        onNext={onNext}
        onBack={() => {}}
        onAccountConnected={onAccountConnected}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Use a personal access token instead/i }));
    fireEvent.click(screen.getByRole('button', { name: /Connect account/i }));

    expect(screen.getByText(/Enter your account name and access token to continue/i)).toBeInTheDocument();
    expect(onAccountConnected).not.toHaveBeenCalled();
    expect(onNext).not.toHaveBeenCalled();
  });

  it('rejects wrong GitHub PAT inline, keeps user on token modal, and prevents connecting', async () => {
    const server = await startLocalGitApiServer((_req, res) => {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Bad credentials' }));
    });

    const onNext = vi.fn();
    const onAccountConnected = vi.fn();

    try {
      render(
        <Step2GitAccount
          onNext={onNext}
          onBack={() => {}}
          onAccountConnected={onAccountConnected}
          providerBaseUrls={{ github: server.url }}
        />
      );

      fireEvent.click(screen.getByRole('button', { name: /Use a personal access token instead/i }));
      fireEvent.change(screen.getByPlaceholderText(/Enter your account email or username/i), {
        target: { value: 'satoshi' },
      });
      fireEvent.change(screen.getByPlaceholderText(/Paste your personal access token/i), {
        target: { value: 'ghp_wrong_secret_123' },
      });
      fireEvent.click(screen.getByRole('button', { name: /Connect account/i }));

      await waitFor(() => {
        expect(screen.getByRole('alert')).toHaveTextContent(/Bad credentials/i);
      });

      expect(screen.getByText('Use an access token')).toBeInTheDocument();
      expect(screen.queryByText(/GitHub is connected/i)).not.toBeInTheDocument();
      expect(onAccountConnected).not.toHaveBeenCalled();
      expect(onNext).not.toHaveBeenCalled();
    } finally {
      await server.close();
    }
  });

  it('rejects wrong GitLab PAT inline and prevents moving to connected state', async () => {
    const server = await startLocalGitApiServer((_req, res) => {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: '401 Unauthorized' }));
    });

    const onNext = vi.fn();
    const onAccountConnected = vi.fn();

    try {
      render(
        <Step2GitAccount
          onNext={onNext}
          onBack={() => {}}
          onAccountConnected={onAccountConnected}
        />
      );

      fireEvent.click(screen.getByText('gitlab.com'));
      fireEvent.click(screen.getByRole('button', { name: /Use a personal access token instead/i }));

      fireEvent.change(screen.getByPlaceholderText(/Enter your account email or username/i), {
        target: { value: 'gitlab-dev' },
      });
      fireEvent.change(screen.getByDisplayValue('https://gitlab.com'), {
        target: { value: server.url },
      });
      fireEvent.change(screen.getByPlaceholderText(/Paste your personal access token/i), {
        target: { value: 'glpat_bad_token' },
      });
      fireEvent.click(screen.getByRole('button', { name: /Connect account/i }));

      await waitFor(() => {
        expect(screen.getByRole('alert')).toHaveTextContent(/401 Unauthorized/i);
      });

      expect(screen.getByText('Use an access token')).toBeInTheDocument();
      expect(screen.queryByText(/GitLab is connected/i)).not.toBeInTheDocument();
      expect(onAccountConnected).not.toHaveBeenCalled();
      expect(onNext).not.toHaveBeenCalled();
    } finally {
      await server.close();
    }
  });

  it('rejects wrong Forgejo / Gitea PAT inline and prevents moving to connected state', async () => {
    const server = await startLocalGitApiServer((_req, res) => {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'token is required or invalid' }));
    });

    const onNext = vi.fn();
    const onAccountConnected = vi.fn();

    try {
      render(
        <Step2GitAccount
          onNext={onNext}
          onBack={() => {}}
          onAccountConnected={onAccountConnected}
        />
      );

      fireEvent.click(screen.getByText('forgejo.org'));
      fireEvent.click(screen.getByRole('button', { name: /Use a personal access token instead/i }));

      fireEvent.change(screen.getByPlaceholderText(/Enter your account email or username/i), {
        target: { value: 'gitea-user' },
      });
      fireEvent.change(screen.getByDisplayValue('https://codeberg.org'), {
        target: { value: server.url },
      });
      fireEvent.change(screen.getByPlaceholderText(/Paste your personal access token/i), {
        target: { value: 'gitea_invalid_pat' },
      });
      fireEvent.click(screen.getByRole('button', { name: /Connect account/i }));

      await waitFor(() => {
        expect(screen.getByRole('alert')).toHaveTextContent(/token is required or invalid/i);
      });

      expect(screen.getByText('Use an access token')).toBeInTheDocument();
      expect(screen.queryByText(/Forgejo is connected/i)).not.toBeInTheDocument();
      expect(onAccountConnected).not.toHaveBeenCalled();
      expect(onNext).not.toHaveBeenCalled();
    } finally {
      await server.close();
    }
  });

  it('shows inline error when Forgejo / Gitea URL is unreachable (nothing spun up)', async () => {
    const deadUrl = await getClosedGitPortUrl();
    const onAccountConnected = vi.fn();

    render(
      <Step2GitAccount
        onNext={() => {}}
        onBack={() => {}}
        onAccountConnected={onAccountConnected}
      />
    );

    fireEvent.click(screen.getByText('forgejo.org'));
    fireEvent.click(screen.getByRole('button', { name: /Use a personal access token instead/i }));

    fireEvent.change(screen.getByPlaceholderText(/Enter your account email or username/i), {
      target: { value: 'gitea-user' },
    });
    fireEvent.change(screen.getByDisplayValue('https://codeberg.org'), {
      target: { value: deadUrl },
    });
    fireEvent.change(screen.getByPlaceholderText(/Paste your personal access token/i), {
      target: { value: 'some_token' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Connect account/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument();
    });

    expect(screen.queryByText(/Forgejo is connected/i)).not.toBeInTheDocument();
    expect(onAccountConnected).not.toHaveBeenCalled();
  });

  it('clears inline error on token edit and connects when corrected with a valid Forgejo / Gitea PAT', async () => {
    const validToken = 'forgejo_valid_pat_999';
    const server = await startLocalGitApiServer((req, res) => {
      if (req.url === '/api/v1/user' && req.headers.authorization === `token ${validToken}`) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            username: 'alice_gitea',
            full_name: 'Alice Contributor',
          })
        );
        return;
      }
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Invalid personal access token' }));
    });

    const onAccountConnected = vi.fn();

    try {
      render(
        <Step2GitAccount
          onNext={() => {}}
          onBack={() => {}}
          onAccountConnected={onAccountConnected}
        />
      );

      fireEvent.click(screen.getByText('forgejo.org'));
      fireEvent.click(screen.getByRole('button', { name: /Use a personal access token instead/i }));

      const accountInput = screen.getByPlaceholderText(/Enter your account email or username/i);
      const urlInput = screen.getByDisplayValue('https://codeberg.org');
      const tokenInput = screen.getByPlaceholderText(/Paste your personal access token/i);

      fireEvent.change(accountInput, { target: { value: 'alice_gitea' } });
      fireEvent.change(urlInput, { target: { value: server.url } });
      fireEvent.change(tokenInput, { target: { value: 'wrong_token' } });
      fireEvent.click(screen.getByRole('button', { name: /Connect account/i }));

      await waitFor(() => {
        expect(screen.getByRole('alert')).toHaveTextContent(/Invalid personal access token/i);
      });

      // Edit token: inline error clears and corrected token connects
      fireEvent.change(tokenInput, { target: { value: validToken } });
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /Connect account/i }));

      await waitFor(() => {
        expect(screen.getByText('Forgejo is connected')).toBeInTheDocument();
      });

      expect(screen.getByText('@alice_gitea')).toBeInTheDocument();
      expect(onAccountConnected).toHaveBeenCalledTimes(1);
    } finally {
      await server.close();
    }
  });
});
