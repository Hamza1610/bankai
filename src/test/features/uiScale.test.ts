import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  applyUiScale,
  clampUiScale,
  clampWorkspaceDimensions,
  getStoredUiScale,
  UI_SCALE_STORAGE_KEY,
} from '@/features/backend/uiScale';

describe('uiScale & Responsive Workspace Bounds', () => {
  afterEach(() => {
    localStorage.removeItem(UI_SCALE_STORAGE_KEY);
    (document.documentElement.style as unknown as { zoom?: string }).zoom = '';
  });

  it('clamps, persists, and dispatches UI zoom scale cleanly', () => {
    expect(clampUiScale(NaN)).toBe(1);
    expect(clampUiScale(0.4)).toBe(0.75);
    expect(clampUiScale(1.8)).toBe(1.35);

    const listener = vi.fn();
    window.addEventListener('bankai-ui-scale', listener);
    try {
      const next = applyUiScale(0.8);
      expect(next).toBe(0.8);
      expect(getStoredUiScale()).toBe(0.8);
      expect(localStorage.getItem(UI_SCALE_STORAGE_KEY)).toBe('0.8');
      expect((document.documentElement.style as unknown as { zoom?: string }).zoom).toBe('0.8');
      expect(listener).toHaveBeenCalled();

      applyUiScale(1);
      expect(getStoredUiScale()).toBe(1);
      expect((document.documentElement.style as unknown as { zoom?: string }).zoom).toBe('');
    } finally {
      window.removeEventListener('bankai-ui-scale', listener);
    }
  });

  it('clamps oversized sidebar, AI panel, and terminal dimensions inside compact 1280x672 and 800x540 viewports', () => {
    // Oversized panels from a desktop monitor moved to 150%-DPI 1080p laptop (1280x672)
    const compactLaptop = clampWorkspaceDimensions(
      { sidebarWidthPx: 620, aiPanelWidthPx: 680, bottomPanelHeightPx: 520 },
      1280,
      672
    );
    expect(compactLaptop.sidebarWidthPx + compactLaptop.aiPanelWidthPx).toBeLessThanOrEqual(1280 - 320);
    expect(compactLaptop.bottomPanelHeightPx).toBeLessThanOrEqual(672 - 230);

    // Minimum supported window size (800x540) preserves minimum center editor width & height
    const minWindow = clampWorkspaceDimensions(
      { sidebarWidthPx: 290, aiPanelWidthPx: 390, bottomPanelHeightPx: 360 },
      800,
      540
    );
    expect(minWindow.sidebarWidthPx + minWindow.aiPanelWidthPx).toBeLessThanOrEqual(800 - 320);
    expect(minWindow.bottomPanelHeightPx).toBeLessThanOrEqual(540 - 230);

    // Normal desktop layout dimensions stay untouched when plenty of space exists
    const desktop = clampWorkspaceDimensions(
      { sidebarWidthPx: 290, aiPanelWidthPx: 390, bottomPanelHeightPx: 240 },
      1440,
      900
    );
    expect(desktop).toEqual({ sidebarWidthPx: 290, aiPanelWidthPx: 390, bottomPanelHeightPx: 240 });
  });
});
