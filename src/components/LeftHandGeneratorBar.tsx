import React, { useEffect, useState } from 'react';
import { ArrowRight, Lock, Shuffle, Trash2, Wand2 } from 'lucide-react';
import type { LeftHandDifficulty } from '../types/music';

interface LeftHandGeneratorBarProps {
  difficulty: LeftHandDifficulty;
  onChangeDifficulty: (level: LeftHandDifficulty) => void;
  hasMelody: boolean;
  hasLeftHand: boolean;
  isManuallyEdited: boolean;
  variationIndex: number;
  statusMessage: string | null;
  onGenerate: () => void;
  onNextVariation: () => void;
  onJumpToLeftHandEdit: () => void;
  onClearLeftHand: () => void;
  lockedMeasureCount: number;
  onUnlockAllMeasures: () => void;
}

const DIFFICULTY_OPTIONS: ReadonlyArray<{
  level: LeftHandDifficulty;
  shortLabel: string;
  desc: string;
  hint: string;
}> = [
  { level: 1, shortLabel: 'Lv.1', desc: '超入門', hint: 'ルート単音' },
  { level: 2, shortLabel: 'Lv.2', desc: '初級', hint: '2音・基本伴奏' },
  { level: 3, shortLabel: 'Lv.3', desc: '中級', hint: '3和音・アルペジオ' },
  { level: 4, shortLabel: 'Lv.4', desc: '上級', hint: 'リッチ伴奏' },
];

export const LeftHandGeneratorBar: React.FC<LeftHandGeneratorBarProps> = ({
  difficulty,
  onChangeDifficulty,
  hasMelody,
  hasLeftHand,
  isManuallyEdited,
  variationIndex,
  statusMessage,
  onGenerate,
  onNextVariation,
  onJumpToLeftHandEdit,
  onClearLeftHand,
  lockedMeasureCount,
  onUnlockAllMeasures,
}) => {
  const [pendingAction, setPendingAction] = useState<
    'generate' | 'variation' | 'unlockAll' | null
  >(null);

  useEffect(() => {
    if (!pendingAction) return;
    const timer = window.setTimeout(() => setPendingAction(null), 4000);
    return () => window.clearTimeout(timer);
  }, [pendingAction]);

  useEffect(() => {
    if (!isManuallyEdited) {
      setPendingAction(null);
    }
  }, [isManuallyEdited]);

  const handlePrimaryClick = () => {
    if (!hasMelody) return;
    if (isManuallyEdited && pendingAction !== 'generate') {
      setPendingAction('generate');
      return;
    }
    setPendingAction(null);
    onGenerate();
  };

  const handleVariationClick = () => {
    if (!hasMelody) return;
    if (isManuallyEdited && pendingAction !== 'variation') {
      setPendingAction('variation');
      return;
    }
    setPendingAction(null);
    onNextVariation();
  };

  const handleUnlockAllClick = () => {
    if (lockedMeasureCount === 0) return;
    if (pendingAction !== 'unlockAll') {
      setPendingAction('unlockAll');
      return;
    }
    setPendingAction(null);
    onUnlockAllMeasures();
  };

  return (
    <div className="shrink-0 border-t border-emerald-200/90 bg-emerald-50/75 px-2.5 py-1 sm:px-3">
      <div className="piano-scroll flex flex-nowrap items-center justify-between gap-1.5 overflow-x-auto">
        {/* Left: Label + Difficulty Selector */}
        <div className="flex shrink-0 items-center gap-1.5">
          <div className="flex items-center gap-1 text-[11px] font-bold whitespace-nowrap text-emerald-900">
            <Wand2 className="h-3.5 w-3.5 text-emerald-700" />
            <span>
              左手自動<span className="hidden lg:inline">作成</span>
            </span>
          </div>

          <div className="flex items-center gap-0.5 rounded-lg bg-white/85 p-0.5 ring-1 ring-emerald-200/80">
            {DIFFICULTY_OPTIONS.map((opt) => {
              const active = difficulty === opt.level;
              return (
                <button
                  key={opt.level}
                  type="button"
                  onClick={() => onChangeDifficulty(opt.level)}
                  aria-pressed={active}
                  title={`${opt.shortLabel} ${opt.desc}（${opt.hint}）`}
                  className={`h-6 rounded-md px-1.5 text-[11px] font-bold whitespace-nowrap transition lg:px-2 ${
                    active
                      ? 'bg-emerald-600 text-white shadow-2xs'
                      : 'text-stone-700 hover:bg-emerald-50'
                  }`}
                >
                  <span>{opt.shortLabel}</span>
                  <span className="hidden lg:inline"> {opt.desc}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Generate / Variation / Edit / Delete */}
        <div className="flex shrink-0 items-center gap-1">
          {!hasMelody && (
            <span className="hidden text-[11px] font-medium whitespace-nowrap text-emerald-900/75 xl:inline">
              先にメロディを入力
            </span>
          )}

          {(pendingAction === 'generate' || pendingAction === 'variation') && (
            <span className="text-[11px] font-bold whitespace-nowrap text-amber-800">
              上書き？
            </span>
          )}

          {lockedMeasureCount > 0 && (
            <button
              type="button"
              onClick={handleUnlockAllClick}
              aria-label={
                pendingAction === 'unlockAll'
                  ? 'すべての小節の固定を解除しますか？'
                  : `${lockedMeasureCount}小節固定中（2回タップで全解除）`
              }
              title="タップで固定を全解除（2回押しで確認）"
              className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-bold whitespace-nowrap transition active:scale-[0.98] ${
                pendingAction === 'unlockAll'
                  ? 'border-amber-700 bg-amber-600 text-white hover:bg-amber-700'
                  : 'border-amber-300 bg-amber-100 text-amber-900 hover:bg-amber-200'
              }`}
            >
              <Lock className="h-3 w-3" />
              <span>
                {pendingAction === 'unlockAll'
                  ? '全解除？'
                  : `${lockedMeasureCount}小節固定`}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={handlePrimaryClick}
            disabled={!hasMelody}
            title={!hasMelody ? '先に右手のメロディを入力してください' : undefined}
            className={`inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-[11px] font-bold whitespace-nowrap text-white shadow-2xs transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 ${
              pendingAction === 'generate'
                ? 'bg-amber-600 hover:bg-amber-700'
                : 'bg-emerald-600 hover:bg-emerald-700'
            }`}
          >
            <Wand2 className="h-3 w-3" />
            <span>
              {pendingAction === 'generate' ? '上書き作成' : '左手を自動作成'}
            </span>
          </button>

          {hasMelody && (
            <button
              type="button"
              onClick={handleVariationClick}
              title={`現在のパターン ${(variationIndex % 3) + 1} / 3`}
              className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-bold whitespace-nowrap transition active:scale-[0.98] ${
                pendingAction === 'variation'
                  ? 'border-amber-400 bg-amber-600 text-white hover:bg-amber-700'
                  : 'border-emerald-300 bg-white text-emerald-900 hover:bg-emerald-100/70'
              }`}
            >
              <Shuffle className="h-3 w-3" />
              <span>
                {pendingAction === 'variation' ? '別パターン上書き' : '別パターン'}
              </span>
            </button>
          )}

          {statusMessage && (
            <span className="hidden items-center rounded-md bg-white/90 px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap text-emerald-900 ring-1 ring-emerald-200 2xl:inline-flex">
              {statusMessage}
            </span>
          )}

          {hasLeftHand && (
            <>
              <button
                type="button"
                onClick={onJumpToLeftHandEdit}
                className="inline-flex h-7 items-center gap-1 rounded-lg border border-emerald-200 bg-white/90 px-2 text-[11px] font-bold whitespace-nowrap text-emerald-800 transition hover:bg-white active:scale-[0.98]"
              >
                <span>
                  <span className="hidden lg:inline">左手を</span>微調整
                </span>
                <ArrowRight className="h-3 w-3" />
              </button>

              <button
                type="button"
                onClick={onClearLeftHand}
                aria-label="左手伴奏を削除"
                title="左手パートを削除（元に戻すで復元可）"
                className="inline-flex h-7 items-center gap-1 rounded-lg border border-rose-200 bg-white px-2 text-[11px] font-bold whitespace-nowrap text-rose-700 transition hover:bg-rose-50 active:scale-[0.98]"
              >
                <Trash2 className="h-3 w-3" />
                <span>
                  <span className="hidden lg:inline">左手を</span>削除
                </span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
