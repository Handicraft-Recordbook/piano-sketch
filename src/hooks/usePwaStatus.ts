import { useSyncExternalStore } from 'react';
import {
  applyPwaUpdate,
  getPwaState,
  subscribePwaState,
  type PwaState,
} from '../pwa/registerServiceWorker';

export interface PwaStatus extends PwaState {
  applyUpdate: () => void;
}

export function usePwaStatus(): PwaStatus {
  const state = useSyncExternalStore(subscribePwaState, getPwaState);
  return {
    ...state,
    applyUpdate: applyPwaUpdate,
  };
}
