/// <reference types="vite/client" />

export interface PwaState {
  isOnline: boolean;
  swRegistered: boolean;
  offlineReady: boolean;
  updateAvailable: boolean;
}

type PwaListener = () => void;

const listeners = new Set<PwaListener>();
let initialized = false;
let userRequestedReload = false;
let activeRegistration: ServiceWorkerRegistration | null = null;

let state: PwaState = {
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  swRegistered: false,
  offlineReady: false,
  updateAvailable: false,
};

function updateState(patch: Partial<PwaState>): void {
  const next: PwaState = { ...state, ...patch };
  if (
    next.isOnline === state.isOnline &&
    next.swRegistered === state.swRegistered &&
    next.offlineReady === state.offlineReady &&
    next.updateAvailable === state.updateAvailable
  ) {
    return;
  }
  state = next;
  for (const listener of listeners) {
    listener();
  }
}

export function getPwaState(): PwaState {
  return state;
}

export function subscribePwaState(listener: PwaListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function applyPwaUpdate(): void {
  if (typeof window === 'undefined') return;
  if (activeRegistration?.waiting) {
    userRequestedReload = true;
    activeRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
    return;
  }
  window.location.reload();
}

export interface InitPwaOptions {
  isProd?: boolean;
  swUrl?: string;
}

/**
 * Registers the production Service Worker and tracks offline/update lifecycle state.
 */
export function initPwaServiceWorker(options?: InitPwaOptions): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  updateState({
    isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  });

  window.addEventListener('online', () => {
    updateState({ isOnline: true });
    if (activeRegistration) {
      void activeRegistration.update().catch(() => {});
    }
  });

  window.addEventListener('offline', () => {
    updateState({ isOnline: false });
  });

  const isProd = options?.isProd ?? import.meta.env.PROD;
  if (!isProd || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }

  const swUrl = options?.swUrl ?? './sw.js';

  const register = async () => {
    const hadController = Boolean(navigator.serviceWorker.controller);

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (userRequestedReload) {
        userRequestedReload = false;
        window.location.reload();
      }
    });

    try {
      const registration = await navigator.serviceWorker.register(swUrl, {
        scope: './',
      });
      activeRegistration = registration;
      updateState({ swRegistered: true });

      if (registration.waiting && hadController) {
        updateState({ updateAvailable: true });
      }

      const trackInstalling = (worker: ServiceWorker | null) => {
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed') {
            const hasExistingController =
              Boolean(navigator.serviceWorker.controller) ||
              Boolean(registration.active && registration.active !== worker);
            if (hasExistingController) {
              updateState({ updateAvailable: true });
            } else {
              updateState({ offlineReady: true });
            }
          }
        });
      };

      if (registration.installing) {
        trackInstalling(registration.installing);
      }

      registration.addEventListener('updatefound', () => {
        trackInstalling(registration.installing);
      });

      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && navigator.onLine) {
          void registration.update().catch(() => {});
        }
      });
    } catch {
      // SW registration failed (e.g. unsupported/insecure origin); app continues normally
    }
  };

  if (document.readyState === 'complete') {
    void register();
  } else {
    window.addEventListener(
      'load',
      () => {
        void register();
      },
      { once: true }
    );
  }
}
