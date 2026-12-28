import React from 'react';
import { MAX_MEASURE_COUNT, MIN_MEASURE_COUNT } from '../music/pitchUtils';
import type { NoteDurationOption, PartId } from '../types/music';

const MEASURE_PRESETS = [4, 8, 12, 16, 24, 32, 48, 64, 96, 128] as const;

interface EditorControlBarProps {
  activePart: PartId;
  onChangeActivePart: (part: PartId) => void;
  selectedDuration: NoteDurationOption;
  onChangeDuration: (duration: NoteDurationOption) => void;
  whiteKeysOnly: boolean;
  onToggleWhiteKeysOnly: () => void;
  measureCount: number;
  onChangeMeasureCount: (nextCount: number) => void;
}

const DURATION_OPTIONS: ReadonlyArray<{
  value: NoteDurationOption;
  label: string;
}> = [
  { value: 1, label: '16分' },
  { value: 2, label: '8分' },
  { value: 4, label: '4分' },
  { value: 8, label: '2分' },
  { value: 16, label: '全音符' },
];

const NoteDurationIcon: React.FC<{ duration: NoteDurationOption }> = ({
  duration,
}) => {
  if (duration === 16) {
    return (
      <svg
        width="14"
        height="14"
        viewBox="0 0 16 16"
        aria-hidden="true"
        className="h-3.5 w-3.5 shrink-0"
      >
        <ellipse
          cx="8"
          cy="9.2"
          rx="4.5"
          ry="3.2"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
        />
      </svg>
    );
  }

  if (duration === 8) {
    return (
      <svg
        width="14"
        height="14"
        viewBox="0 0 16 16"
        aria-hidden="true"
        className="h-3.5 w-3.5 shrink-0"
      >
        <ellipse
          cx="6.8"
          cy="11.8"
          rx="3.1"
          ry="2.2"
          transform="rotate(-20 6.8 11.8)"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.55"
        />
        <path
          d="M9.6 11.1V2.6"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.55"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (duration === 4) {
    return (
      <svg
        width="14"
        height="14"
        viewBox="0 0 16 16"
        aria-hidden="true"
        className="h-3.5 w-3.5 shrink-0"
      >
        <ellipse
          cx="6.8"
          cy="11.8"
          rx="3.1"
          ry="2.2"
          transform="rotate(-20 6.8 11.8)"
          fill="currentColor"
        />
        <path
          d="M9.6 11.2V2.6"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.55"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (duration === 1) {
    // 16th note (two distinct curved flags)
    return (
      <svg
        width="14"
        height="14"
        viewBox="0 0 16 16"
        aria-hidden="true"
        className="h-3.5 w-3.5 shrink-0"
      >
        <ellipse
          cx="5.3"
          cy="12"
          rx="3"
          ry="2.1"
          transform="rotate(-20 5.3 12)"
          fill="currentColor"
        />
        <path
          d="M8.1 11.3V2.2C10.8 3.2 12.6 4.7 12.3 7.2M8.1 5.6C10.8 6.6 12.6 8.1 12.3 10.6"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.45"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  // 8th note (duration === 2)
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      aria-hidden="true"
      className="h-3.5 w-3.5 shrink-0"
    >
      <ellipse
        cx="5.5"
        cy="11.8"
        rx="3.1"
        ry="2.2"
        transform="rotate(-20 5.5 11.8)"
        fill="currentColor"
      />
      <path
        d="M8.3 11.2V2.6C10.8 3.6 12.6 5.4 12.2 8.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.55"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};

export const EditorControlBar: React.FC<EditorControlBarProps> = ({
  activePart,
  onChangeActivePart,
  selectedDuration,
  onChangeDuration,
  whiteKeysOnly,
  onToggleWhiteKeysOnly,
  measureCount,
  onChangeMeasureCount,
}) => {
  return (
    <div className="shrink-0 border-y border-stone-200 bg-white px-2.5 py-1 sm:px-3">
      <div className="piano-scroll flex flex-nowrap items-center justify-between gap-1.5 overflow-x-auto">
        {/* Edit Part Tabs */}
        <div className="flex shrink-0 items-center gap-0.5 rounded-lg bg-stone-100 p-0.5">
          <button
            type="button"
            onClick={() => onChangeActivePart('melody')}
            aria-pressed={activePart === 'melody'}
            className={`h-7 rounded-md px-2 text-[11px] font-bold whitespace-nowrap transition ${
              activePart === 'melody'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            右手<span className="hidden lg:inline">（メロディ）</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeActivePart('leftHand')}
            aria-pressed={activePart === 'leftHand'}
            className={`h-7 rounded-md px-2 text-[11px] font-bold whitespace-nowrap transition ${
              activePart === 'leftHand'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            左手<span className="hidden lg:inline">（伴奏）</span>
          </button>
        </div>

        {/* Note Duration Selector */}
        <div className="flex shrink-0 items-center gap-1">
          <span className="hidden text-[11px] font-semibold whitespace-nowrap text-stone-500 xl:inline">
            音符の長さ:
          </span>
          <div className="flex items-center gap-0.5 rounded-lg bg-stone-100 p-0.5">
            {DURATION_OPTIONS.map((opt) => {
              const active = selectedDuration === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onChangeDuration(opt.value)}
                  aria-pressed={active}
                  className={`inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-bold whitespace-nowrap transition ${
                    active
                      ? 'bg-stone-900 text-white shadow-xs'
                      : 'text-stone-700 hover:bg-white'
                  }`}
                >
                  <NoteDurationIcon duration={opt.value} />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* White-keys Toggle & Measure Count */}
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onToggleWhiteKeysOnly}
            aria-pressed={whiteKeysOnly}
            className={`h-7 rounded-lg border px-2 text-[11px] font-bold whitespace-nowrap transition ${
              whiteKeysOnly
                ? 'border-indigo-300 bg-indigo-50 text-indigo-800'
                : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
            }`}
          >
            白鍵のみ {whiteKeysOnly ? 'ON' : 'OFF'}
          </button>

          <div className="flex h-7 items-center gap-0.5 rounded-lg border border-stone-200 bg-stone-50 px-1">
            <button
              type="button"
              onClick={() =>
                onChangeMeasureCount(Math.max(MIN_MEASURE_COUNT, measureCount - 4))
              }
              disabled={measureCount <= MIN_MEASURE_COUNT}
              aria-label="小節を4小節減らす"
              className="h-6 rounded-md bg-white px-1.5 text-[11px] font-bold text-stone-700 shadow-2xs hover:bg-stone-100 disabled:opacity-40"
            >
              -4
            </button>
            <select
              aria-label="小節数を選択"
              value={measureCount}
              onChange={(e) => onChangeMeasureCount(Number(e.target.value))}
              className="h-6 cursor-pointer rounded-md bg-transparent px-0.5 text-center text-[11px] font-bold tabular-nums text-stone-700 outline-hidden hover:bg-white focus:bg-white"
            >
              {(MEASURE_PRESETS.includes(
                measureCount as (typeof MEASURE_PRESETS)[number]
              )
                ? MEASURE_PRESETS
                : [...MEASURE_PRESETS, measureCount].sort((a, b) => a - b)
              ).map((cnt) => (
                <option key={cnt} value={cnt}>
                  {cnt}小節
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() =>
                onChangeMeasureCount(Math.min(MAX_MEASURE_COUNT, measureCount + 4))
              }
              disabled={measureCount >= MAX_MEASURE_COUNT}
              aria-label="小節を4小節増やす"
              className="h-6 rounded-md bg-white px-1.5 text-[11px] font-bold text-stone-700 shadow-2xs hover:bg-stone-100 disabled:opacity-40"
            >
              +4
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
