import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { TopMenuBar } from '@/components/common/TopMenuBar';
import { StatusBar } from '@/components/common/StatusBar';

describe('Shell Components (TDD)', () => {
  it('renders TopMenuBar with IDE menus and active repository without duplicate toolbar actions', () => {
    render(
      <TopMenuBar
        repo="bitcoin/bitcoin"
        onOpenProject={() => {}}
        onOpenSettings={() => {}}
        onToggleAiPanel={() => {}}
      />
    );

    expect(screen.getByText('File')).toBeInTheDocument();
    expect(screen.getByText('Edit')).toBeInTheDocument();
    expect(screen.getByText('Selection')).toBeInTheDocument();
    expect(screen.getByText('View')).toBeInTheDocument();
    expect(screen.getByText('Go')).toBeInTheDocument();
    expect(screen.getByText('Terminal')).toBeInTheDocument();
    expect(screen.getByText('Help')).toBeInTheDocument();
    expect(screen.getByText('bitcoin/bitcoin')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Open project/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Settings$/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Hide AI Partner panel/i })).toBeInTheDocument();
  });

  it('renders StatusBar with policy badge, index status, branch, and model', () => {
    render(
      <StatusBar
        policy="Strict AI policy"
        branch="main"
        model="Claude Sonnet"
        level="New contributor"
        indexStatus="Index ready"
      />
    );

    expect(screen.getByText('Strict AI policy')).toBeInTheDocument();
    expect(screen.getByText('Index ready')).toBeInTheDocument();
    expect(screen.getByText('main')).toBeInTheDocument();
    expect(screen.getByText('Claude Sonnet')).toBeInTheDocument();
    expect(screen.getByText('New contributor')).toBeInTheDocument();
    expect(screen.getByText('UTF-8')).toBeInTheDocument();
    expect(screen.getByText('LF')).toBeInTheDocument();
  });
});
