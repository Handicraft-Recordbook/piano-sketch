import { describe, expect, it } from 'vitest';
import {
  OFFLINE_GUIDE_DISMISSED_KEY,
  isOfflineGuideDismissed,
  isStandalonePwa,
  setOfflineGuideDismissed,
  shouldAutoShowOfflineGuide,
  type KeyValueStorage,
} from '../offlineGuidePrefs';

function createMemoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

describe('offlineGuidePrefs', () => {
  it('detects standalone PWA via display-mode media query and iOS navigator.standalone', () => {
    expect(
      isStandalonePwa({
        matchMedia: (q) => ({ matches: q === '(display-mode: standalone)' }),
        navigator: { standalone: false },
      })
    ).toBe(true);

    expect(
      isStandalonePwa({
        matchMedia: () => ({ matches: false }),
        navigator: { standalone: true },
      })
    ).toBe(true);

    expect(
      isStandalonePwa({
        matchMedia: () => ({ matches: false }),
        navigator: { standalone: false },
      })
    ).toBe(false);

    expect(isStandalonePwa(undefined)).toBe(false);
  });

  it('persists and clears dismissed flag safely in storage', () => {
    const storage = createMemoryStorage();
    expect(isOfflineGuideDismissed(storage)).toBe(false);

    setOfflineGuideDismissed(true, storage);
    expect(storage.getItem(OFFLINE_GUIDE_DISMISSED_KEY)).toBe('1');
    expect(isOfflineGuideDismissed(storage)).toBe(true);

    setOfflineGuideDismissed(false, storage);
    expect(storage.getItem(OFFLINE_GUIDE_DISMISSED_KEY)).toBeNull();
    expect(isOfflineGuideDismissed(storage)).toBe(false);
  });

  it('auto-shows offline guide only when not standalone and not dismissed', () => {
    expect(
      shouldAutoShowOfflineGuide({ isStandalone: false, isDismissed: false })
    ).toBe(true);
    expect(
      shouldAutoShowOfflineGuide({ isStandalone: true, isDismissed: false })
    ).toBe(false);
    expect(
      shouldAutoShowOfflineGuide({ isStandalone: false, isDismissed: true })
    ).toBe(false);
    expect(
      shouldAutoShowOfflineGuide({ isStandalone: true, isDismissed: true })
    ).toBe(false);
  });
});
