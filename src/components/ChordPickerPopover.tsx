import React, { useEffect } from 'react';
import { Lock, Unlock, X } from 'lucide-react';
import type {
  ChordCandidateInfo,
  ChordSlotScope,
} from '../music/leftHandArranger';

interface ChordPickerPopoverProps {
  measureIndex: number;
  scope: ChordSlotScope;
  anchorRect: { left: number; top: number; bottom: number; width: number };
  candidates: ChordCandidateInfo[];
  onSelectChord: (chordName: string) => void;
  onClose: () => void;
  isMeasureLocked: boolean;
  onToggleLockMeasure: () => void;
}

export const ChordPickerPopover: React.FC<ChordPickerPopoverProps> = ({
  measureIndex,
  scope,
  anchorRect,
  candidates,
  onSelectChord,
  onClose,
  isMeasureLocked,
  onToggleLockMeasure,
}) => {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const popoverWidth = 296;
  const viewportW =
    typeof window !== 'undefined' ? window.innerWidth : 768;
  const viewportH =
    typeof window !== 'undefined' ? window.innerHeight : 1024;

  const left = Math.max(
    12,
    Math.min(
      viewportW - popoverWidth - 12,
      anchorRect.left + anchorRect.width / 2 - popoverWidth / 2
    )
  );
  const fitsBelow = anchorRect.bottom + 290 <= viewportH;
  const top = fitsBelow
    ? anchorRect.bottom + 6
    : Math.max(12, anchorRect.top - 280);

  const scopeSuffix =
    scope === 'first' ? '（前半）' : scope === 'second' ? '（後半）' : '';

  return (
    <div
      className="fixed inset-0 z-40 print:hidden"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label={`${measureIndex + 1}小節${scopeSuffix}のコード候補`}
        onClick={(e) => e.stopPropagation()}
        style={{ left, top, width: popoverWidth }}
        className="fixed rounded-2xl border border-stone-300 bg-white p-3 shadow-2xl"
      >
        <div className="mb-2 flex items-center justify-between border-b border-stone-100 pb-1.5">
          <div>
            <div className="text-xs font-bold text-stone-800">
              {measureIndex + 1}小節{scopeSuffix} のコードを選ぶ
            </div>
            <div className="mt-1 flex items-center gap-2.5 text-[10px] font-semibold text-stone-600">
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-blue-600" />
                選択中
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full border border-sky-400 bg-sky-200" />
                他の候補
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full border border-stone-300 bg-stone-200" />
                その他
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-stone-500 transition hover:bg-stone-100 hover:text-stone-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-4 gap-1.5">
          {candidates.map((c) => {
            const tierClasses =
              c.tier === 'selected'
                ? 'border-blue-700 bg-blue-600 text-white shadow-xs'
                : c.tier === 'recommended'
                  ? 'border-sky-300 bg-sky-100 text-sky-900 hover:bg-sky-200'
                  : 'border-stone-200 bg-stone-100 text-stone-500 hover:bg-stone-200 hover:text-stone-700';

            return (
              <button
                key={c.chordName}
                type="button"
                aria-pressed={c.tier === 'selected'}
                data-chord-tier={c.tier}
                data-chord-name={c.chordName}
                onClick={() => onSelectChord(c.chordName)}
                className={`h-9 rounded-xl border px-1 text-xs font-bold transition active:scale-95 ${tierClasses}`}
              >
                {c.chordName}
              </button>
            );
          })}
        </div>

        <div className="mt-2.5 border-t border-stone-100 pt-2">
          <button
            type="button"
            aria-pressed={isMeasureLocked}
            onClick={onToggleLockMeasure}
            className={`inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-xl border px-2 text-xs font-bold transition active:scale-[0.98] ${
              isMeasureLocked
                ? 'border-amber-400 bg-amber-100 text-amber-950 hover:bg-amber-200'
                : 'border-stone-200 bg-stone-50 text-stone-700 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-900'
            }`}
          >
            {isMeasureLocked ? (
              <>
                <Lock className="h-3.5 w-3.5" />
                <span>この小節を固定中（タップで解除）</span>
              </>
            ) : (
              <>
                <Unlock className="h-3.5 w-3.5" />
                <span>この小節の左手とコードを固定</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
