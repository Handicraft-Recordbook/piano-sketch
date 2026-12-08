import React, { useEffect, useState } from 'react';
import { Check, RefreshCw, WifiOff, X } from 'lucide-react';
import { usePwaStatus } from '../hooks/usePwaStatus';

/**
 * Floating non-intrusive PWA status pill (update prompt, offline mode notice, or initial cache confirmation).
 * Leaves TopToolbar's single-row 39px height untouched.
 */
export const PwaStatusToast: React.FC = () => {
  const { isOnline, offlineReady, updateAvailable, applyUpdate } =
    usePwaStatus();
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const [offlineDismissed, setOfflineDismissed] = useState(false);
  const [offlineReadyDismissed, setOfflineReadyDismissed] = useState(false);

  // Re-arm the offline pill whenever connectivity cycles back online -> offline
  useEffect(() => {
    if (isOnline) {
      setOfflineDismissed(false);
    }
  }, [isOnline]);

  // Auto-hide the first-time "offline ready" confirmation after 4 seconds
  useEffect(() => {
    if (!offlineReady || offlineReadyDismissed) return;
    const timer = window.setTimeout(() => {
      setOfflineReadyDismissed(true);
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [offlineReady, offlineReadyDismissed]);

  if (updateAvailable && !updateDismissed) {
    return (
      <div
        role="status"
        aria-live="polite"
        style={{ bottom: 'calc(0.75rem + env(safe-area-inset-bottom, 0px))' }}
        className="fixed right-3 z-50 flex items-center gap-2 rounded-full border border-blue-200 bg-white/95 px-3 py-1.5 text-xs font-medium text-stone-700 shadow-lg backdrop-blur-xs print:hidden"
      >
        <RefreshCw className="h-3.5 w-3.5 text-blue-600" />
        <span>新しいバージョンがあります</span>
        <button
          type="button"
          onClick={applyUpdate}
          className="rounded-full bg-blue-600 px-2.5 py-0.5 text-[11px] font-semibold text-white transition hover:bg-blue-700"
        >
          更新
        </button>
        <button
          type="button"
          onClick={() => setUpdateDismissed(true)}
          aria-label="閉じる"
          className="rounded-full p-0.5 text-stone-400 transition hover:bg-stone-100 hover:text-stone-600"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  if (!isOnline && !offlineDismissed) {
    return (
      <div
        role="status"
        aria-live="polite"
        style={{ bottom: 'calc(0.75rem + env(safe-area-inset-bottom, 0px))' }}
        className="fixed right-3 z-50 flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-800/95 px-3 py-1.5 text-xs font-medium text-slate-100 shadow-lg backdrop-blur-xs print:hidden"
      >
        <WifiOff className="h-3.5 w-3.5 text-amber-300" />
        <span>オフライン動作中（端末内に保存）</span>
        <button
          type="button"
          onClick={() => setOfflineDismissed(true)}
          aria-label="閉じる"
          className="ml-0.5 rounded-full p-0.5 text-slate-300 transition hover:bg-slate-700 hover:text-white"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  if (offlineReady && !offlineReadyDismissed) {
    return (
      <div
        role="status"
        aria-live="polite"
        style={{ bottom: 'calc(0.75rem + env(safe-area-inset-bottom, 0px))' }}
        className="fixed right-3 z-50 flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50/95 px-3 py-1.5 text-xs font-medium text-emerald-800 shadow-md backdrop-blur-xs print:hidden"
      >
        <Check className="h-3.5 w-3.5 text-emerald-600" />
        <span>オフラインで利用できます</span>
      </div>
    );
  }

  return null;
};
