export const OFFLINE_GUIDE_DISMISSED_KEY = 'piano-sketch:hide-offline-guide';

export interface StandaloneCheckWindow {
  matchMedia?: (query: string) => { matches: boolean };
  navigator?: { standalone?: boolean };
}

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * Returns true when running as an installed Home Screen / standalone PWA
 * (supports both standard display-mode: standalone and classic iOS/iPadOS navigator.standalone).
 */
export function isStandalonePwa(
  win: StandaloneCheckWindow | undefined = typeof window !== 'undefined'
    ? (window as unknown as StandaloneCheckWindow)
    : undefined
): boolean {
  if (!win) return false;

  try {
    if (win.navigator?.standalone === true) {
      return true;
    }
  } catch {
    // Ignore restricted navigator access
  }

  try {
    if (win.matchMedia?.('(display-mode: standalone)')?.matches === true) {
      return true;
    }
  } catch {
    // Ignore unsupported matchMedia
  }

  return false;
}

function getDefaultStorage(): KeyValueStorage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function isOfflineGuideDismissed(
  storage: KeyValueStorage | null = getDefaultStorage()
): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(OFFLINE_GUIDE_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function setOfflineGuideDismissed(
  dismissed: boolean,
  storage: KeyValueStorage | null = getDefaultStorage()
): void {
  if (!storage) return;
  try {
    if (dismissed) {
      storage.setItem(OFFLINE_GUIDE_DISMISSED_KEY, '1');
    } else {
      storage.removeItem(OFFLINE_GUIDE_DISMISSED_KEY);
    }
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function shouldAutoShowOfflineGuide(options: {
  isStandalone: boolean;
  isDismissed: boolean;
}): boolean {
  return !options.isStandalone && !options.isDismissed;
}
