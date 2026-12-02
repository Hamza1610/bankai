import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { WelcomeWizard } from '@/components/setup/WelcomeWizard';

describe('WelcomeWizard (TDD)', () => {
  it('renders Step 1 with welcome headline and feature cards', () => {
    render(<WelcomeWizard onComplete={() => {}} />);

    expect(screen.getByText(/WELCOME TO BANKAI/i)).toBeInTheDocument();
    expect(screen.getByText(/Understand deeply\. Contribute accountably\./i)).toBeInTheDocument();
    expect(screen.getByText(/Explore the project/i)).toBeInTheDocument();
    expect(screen.getByText(/Learn with a partner/i)).toBeInTheDocument();
    expect(screen.getByText(/Stay the author/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Get started/i })).toBeInTheDocument();
  });

  it('navigates from Step 1 to Step 2 (Git account) and displays Forgejo', () => {
    render(<WelcomeWizard onComplete={() => {}} />);

    const getStartedBtn = screen.getByRole('button', { name: /Get started/i });
    fireEvent.click(getStartedBtn);

    expect(screen.getByText(/Connect a Git account/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'GitHub' })).toBeInTheDocument();
    expect(screen.getByText('GitLab')).toBeInTheDocument();
    expect(screen.getByText('Forgejo')).toBeInTheDocument();
  });

  it('toggles PAT visibility on Step 2', () => {
    render(<WelcomeWizard onComplete={() => {}} />);

    fireEvent.click(screen.getByRole('button', { name: /Get started/i }));

    // Switch to PAT mode
    fireEvent.click(screen.getByText(/Use a personal access token instead/i));

    const tokenInput = screen.getByPlaceholderText(/access token/i) as HTMLInputElement;
    expect(tokenInput.type).toBe('password');

    // Click Eye toggle
    const toggleBtn = screen.getByTitle(/Show token/i);
    fireEvent.click(toggleBtn);
    expect(tokenInput.type).toBe('text');

    // Click EyeOff toggle
    fireEvent.click(screen.getByTitle(/Hide token/i));
    expect(tokenInput.type).toBe('password');
  });

  it('navigates through steps to Step 3 (AI provider) and supports key visibility toggle', () => {
    render(<WelcomeWizard onComplete={() => {}} />);

    // Step 1 -> Step 2
    fireEvent.click(screen.getByRole('button', { name: /Get started/i }));

    // Step 2 -> Step 3
    const skipBtn = screen.getByRole('button', { name: /Skip for now/i });
    fireEvent.click(skipBtn);

    expect(screen.getByText(/Add LLM Provider/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Stronghold/i).length).toBeGreaterThan(0);

    // Verify API key field is empty and toggles visibility
    const apiKeyInput = screen.getByPlaceholderText(/sk-ant-api03/i) as HTMLInputElement;
    expect(apiKeyInput.type).toBe('password');

    const toggleBtn = screen.getByTitle(/Show key/i);
    fireEvent.click(toggleBtn);
    expect(apiKeyInput.type).toBe('text');

    // Step 3 -> Step 4
    const nextBtn = screen.getByRole('button', { name: /Continue/i });
    fireEvent.click(nextBtn);

    expect(screen.getByText(/Where do you want to contribute\?/i)).toBeInTheDocument();
  });

  it('allows going back from Step 2 to Step 1', () => {
    render(<WelcomeWizard onComplete={() => {}} />);

    fireEvent.click(screen.getByRole('button', { name: /Get started/i }));
    expect(screen.getByText(/Connect a Git account/i)).toBeInTheDocument();

    const backBtn = screen.getByRole('button', { name: /Back/i });
    fireEvent.click(backBtn);

    expect(screen.getByText(/WELCOME TO BANKAI/i)).toBeInTheDocument();
  });
});
