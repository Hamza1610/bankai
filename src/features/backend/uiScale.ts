import { backendApi, isTauriRuntime } from './tauriApi';

export const UI_SCALE_STORAGE_KEY = 'bankai.uiScale';
export const UI_SCALE_OPTIONS = [0.8, 0.9, 1, 1.1, 1.2] as const;

export function clampUiScale(scale: number): number {
  if (!Number.isFinite(scale)) return 1;
  return Math.round(Math.min(1.35, Math.max(0.75, scale)) * 100) / 100;
}

export function getStoredUiScale(): number {
  try {
    const raw = localStorage.getItem(UI_SCALE_STORAGE_KEY);
    if (!raw) return 1;
    return clampUiScale(Number(raw));
  } catch {
    return 1;
  }
}

export function applyUiScale(scale: number): number {
  const clamped = clampUiScale(scale);
  try {
    localStorage.setItem(UI_SCALE_STORAGE_KEY, String(clamped));
  } catch {
    // Ignore storage errors
  }

  if (isTauriRuntime()) {
    void backendApi.setWebviewZoom(clamped).catch(() => {});
  } else if (typeof document !== 'undefined') {
    document.documentElement.style.setProperty('--ui-scale', String(clamped));
    (document.documentElement.style as unknown as { zoom?: string }).zoom =
      clamped === 1 ? '' : String(clamped);
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bankai-ui-scale', { detail: clamped }));
  }

  return clamped;
}

export interface ViewportWorkspaceBounds {
  sidebarWidthPx: number;
  aiPanelWidthPx: number;
  bottomPanelHeightPx: number;
}

/**
 * Clamps sidebar, AI panel, and bottom terminal dock sizes against the current
 * viewport dimensions so resizing or compact DPI screens never push controls off-screen.
 */
export function clampWorkspaceDimensions(
  dims: ViewportWorkspaceBounds,
  viewportWidth: number,
  viewportHeight: number
): ViewportWorkspaceBounds {
  const safeW = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1280;
  const safeH = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 720;

  // Leave minimum room for ActivityBar (~48px) and center editor column (~260px)
  const maxSidebar = Math.max(180, safeW - 340);
  const maxAi = Math.max(220, safeW - 340);
  const sidebarWidthPx = Math.min(maxSidebar, Math.max(140, dims.sidebarWidthPx));
  let aiPanelWidthPx = Math.min(maxAi, Math.max(220, dims.aiPanelWidthPx));

  const availableBoth = Math.max(360, safeW - 320);
  let clampedSidebar = sidebarWidthPx;
  if (clampedSidebar + aiPanelWidthPx > availableBoth) {
    aiPanelWidthPx = Math.max(220, availableBoth - clampedSidebar);
    if (clampedSidebar + aiPanelWidthPx > availableBoth) {
      clampedSidebar = Math.max(140, availableBoth - aiPanelWidthPx);
    }
  }

  // Reserve space for TopMenuBar (~40px), StatusBar (~28px), and editor header (~150px)
  const maxBottom = Math.max(120, safeH - 230);
  const bottomPanelHeightPx = Math.min(maxBottom, Math.max(96, dims.bottomPanelHeightPx));

  return {
    sidebarWidthPx: Math.round(clampedSidebar),
    aiPanelWidthPx: Math.round(aiPanelWidthPx),
    bottomPanelHeightPx: Math.round(bottomPanelHeightPx),
  };
}
