import React from 'react';
import {
  ArrowLeft,
  BookOpen,
  Play,
  Printer,
  Repeat,
  RotateCcw,
  ScrollText,
  Square,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { StandViewMode } from '../music/scoreBuilder';

interface MusicStandToolbarProps {
  onExit: () => void;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onRewind: () => void;
  isLooping: boolean;
  onToggleLoop: () => void;
  tempo: number;
  onTempoChange: (tempo: number) => void;
  melodyEnabled: boolean;
  onToggleMelody: () => void;
  leftHandEnabled: boolean;
  onToggleLeftHand: () => void;
  metronomeEnabled: boolean;
  onToggleMetronome: () => void;
  hasChords: boolean;
  showChords: boolean;
  onToggleShowChords: () => void;
  standViewMode: StandViewMode;
  onChangeStandViewMode: (mode: StandViewMode) => void;
  wakeLockSupported: boolean;
  wakeLockEnabled: boolean;
  wakeLockActive: boolean;
  onToggleWakeLock: () => void;
  onPrint: () => void;
}

export const MusicStandToolbar: React.FC<MusicStandToolbarProps> = ({
  onExit,
  isPlaying,
  onTogglePlay,
  onRewind,
  isLooping,
  onToggleLoop,
  tempo,
  onTempoChange,
  melodyEnabled,
  onToggleMelody,
  leftHandEnabled,
  onToggleLeftHand,
  metronomeEnabled,
  onToggleMetronome,
  hasChords,
  showChords,
  onToggleShowChords,
  standViewMode,
  onChangeStandViewMode,
  wakeLockSupported,
  wakeLockEnabled,
  wakeLockActive,
  onToggleWakeLock,
  onPrint,
}) => {
  return (
    <header className="shrink-0 border-b border-stone-200 bg-white/95 px-1 py-1 shadow-xs backdrop-blur-xs print:hidden lg:px-3">
      <div className="piano-scroll flex flex-nowrap items-center justify-between gap-2 overflow-x-auto lg:gap-4">
        {/* Left: Back to Editor */}
        <div className="flex shrink-0 items-center">
          <button
            type="button"
            onClick={onExit}
            aria-label="編集画面に戻る"
            className="inline-flex h-7 shrink-0 items-center gap-0.5 rounded-lg border border-stone-300 bg-white px-1 text-[11px] font-bold whitespace-nowrap text-stone-700 shadow-2xs transition hover:bg-stone-100 active:scale-[0.98] lg:gap-1 lg:px-2"
          >
            <ArrowLeft className="h-3.5 w-3.5 text-stone-600" />
            <span className="xl:hidden">戻る</span>
            <span className="hidden xl:inline">編集に戻る</span>
          </button>
        </div>

        {/* Center: Practice Transport + Tempo */}
        <div className="flex shrink-0 items-center gap-2 lg:gap-4">
          <div className="flex items-center gap-0.5 rounded-lg border border-stone-200 bg-stone-50 p-0.5">
            <button
              type="button"
              onClick={onRewind}
              aria-label="先頭へ戻る"
              title="先頭へ戻る"
              className="flex h-6 w-6 items-center justify-center rounded-md text-stone-700 transition hover:bg-white active:scale-95 lg:w-7"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? '停止' : '再生'}
              className={`inline-flex h-6 min-w-[44px] items-center justify-center gap-0.5 rounded-md px-1.5 text-[11px] font-bold whitespace-nowrap text-white shadow-xs transition active:scale-95 lg:min-w-[58px] lg:gap-1 lg:px-2 ${
                isPlaying
                  ? 'bg-rose-600 hover:bg-rose-700'
                  : 'bg-stone-900 hover:bg-stone-800'
              }`}
            >
              {isPlaying ? (
                <>
                  <Square className="h-3 w-3 fill-current" />
                  <span>停止</span>
                </>
              ) : (
                <>
                  <Play className="h-3 w-3 fill-current" />
                  <span>再生</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onToggleLoop}
              aria-pressed={isLooping}
              aria-label="ループ再生"
              title="ループ再生"
              className={`inline-flex h-6 items-center gap-1 rounded-md px-1 text-[11px] font-semibold whitespace-nowrap transition active:scale-95 lg:px-1.5 ${
                isLooping
                  ? 'bg-amber-100 text-amber-900 ring-1 ring-amber-300'
                  : 'text-stone-600 hover:bg-white'
              }`}
            >
              <Repeat className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">ループ</span>
            </button>
          </div>

          <div className="flex h-7 items-center gap-0.5 rounded-lg border border-stone-200 bg-stone-50 px-1">
            <button
              type="button"
              onClick={() => onTempoChange(Math.max(40, tempo - 5))}
              aria-label="テンポを下げる"
              className="flex h-6 w-5 items-center justify-center rounded-md bg-white text-xs font-bold text-stone-700 shadow-2xs hover:bg-stone-100 active:scale-95 lg:w-6"
            >
              −
            </button>
            <div className="flex min-w-[24px] flex-col items-center leading-none lg:min-w-[36px]">
              <span className="text-[8px] font-medium text-stone-500">BPM</span>
              <span className="text-[11px] font-bold tabular-nums text-stone-800">
                {tempo}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onTempoChange(Math.min(180, tempo + 5))}
              aria-label="テンポを上げる"
              className="flex h-6 w-5 items-center justify-center rounded-md bg-white text-xs font-bold text-stone-700 shadow-2xs hover:bg-stone-100 active:scale-95 lg:w-6"
            >
              ＋
            </button>
          </div>
        </div>

        {/* Right: Practice Mute Toggles, Chords, Scroll/Page-Turn Toggle, Wake Lock, Print/PDF */}
        <div className="flex shrink-0 items-center gap-2 lg:gap-4 xl:gap-5">
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={onToggleMelody}
              aria-pressed={melodyEnabled}
              className={`inline-flex h-7 items-center gap-0.5 rounded-lg border px-1 text-[11px] font-bold whitespace-nowrap transition active:scale-[0.98] lg:gap-1 lg:px-2 ${
                melodyEnabled
                  ? 'border-blue-500 bg-blue-600 text-white shadow-xs'
                  : 'border-stone-200 bg-stone-100 text-stone-500 hover:bg-stone-200'
              }`}
            >
              {melodyEnabled ? (
                <Volume2 className="h-3.5 w-3.5" />
              ) : (
                <VolumeX className="h-3.5 w-3.5" />
              )}
              <span>右手</span>
            </button>

            <button
              type="button"
              onClick={onToggleLeftHand}
              aria-pressed={leftHandEnabled}
              className={`inline-flex h-7 items-center gap-0.5 rounded-lg border px-1 text-[11px] font-bold whitespace-nowrap transition active:scale-[0.98] lg:gap-1 lg:px-2 ${
                leftHandEnabled
                  ? 'border-emerald-500 bg-emerald-600 text-white shadow-xs'
                  : 'border-stone-200 bg-stone-100 text-stone-500 hover:bg-stone-200'
              }`}
            >
              {leftHandEnabled ? (
                <Volume2 className="h-3.5 w-3.5" />
              ) : (
                <VolumeX className="h-3.5 w-3.5" />
              )}
              <span>左手</span>
            </button>

            <button
              type="button"
              onClick={onToggleMetronome}
              aria-pressed={metronomeEnabled}
              aria-label="メトロノーム"
              className={`inline-flex h-7 items-center gap-0.5 rounded-lg border px-1 text-[11px] font-bold whitespace-nowrap transition active:scale-[0.98] lg:gap-1 lg:px-2 ${
                metronomeEnabled
                  ? 'border-amber-400 bg-amber-500 text-white shadow-xs'
                  : 'border-stone-200 bg-stone-100 text-stone-500 hover:bg-stone-200'
              }`}
            >
              {metronomeEnabled ? (
                <Volume2 className="h-3.5 w-3.5" />
              ) : (
                <VolumeX className="h-3.5 w-3.5" />
              )}
              <span className="hidden xl:inline">メトロノーム</span>
              <span className="xl:hidden">メトロ</span>
            </button>
          </div>

          {hasChords && (
            <button
              type="button"
              onClick={onToggleShowChords}
              aria-pressed={showChords}
              aria-label={`コード表示 ${showChords ? 'ON' : 'OFF'}`}
              className={`inline-flex h-7 shrink-0 items-center rounded-lg border px-1 text-[11px] font-bold whitespace-nowrap transition active:scale-95 lg:px-2 ${
                showChords
                  ? 'border-indigo-200 bg-indigo-50 text-indigo-800'
                  : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-100'
              }`}
            >
              <span className="xl:hidden">コード</span>
              <span className="hidden xl:inline">
                コード {showChords ? 'ON' : 'OFF'}
              </span>
            </button>
          )}

          {/* 2-way View Mode Toggle: Scroll vs Page-Turn */}
          <div
            role="group"
            aria-label="譜面台表示モード"
            className="flex h-7 shrink-0 items-center gap-0.5 rounded-lg border border-stone-200 bg-stone-100 p-0.5"
          >
            <button
              type="button"
              onClick={() => onChangeStandViewMode('scroll')}
              aria-pressed={standViewMode === 'scroll'}
              title="スクロール表示（横4小節固定・再生中は自動スクロール）"
              className={`inline-flex h-6 items-center gap-0.5 rounded-md px-1 text-[10px] font-bold whitespace-nowrap transition active:scale-95 lg:px-2 lg:text-[11px] ${
                standViewMode === 'scroll'
                  ? 'bg-stone-900 text-white shadow-2xs'
                  : 'text-stone-600 hover:bg-white'
              }`}
            >
              <ScrollText className="hidden h-3 w-3 lg:block" />
              <span>スクロール</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeStandViewMode('page')}
              aria-pressed={standViewMode === 'page'}
              title="譜めくり表示（左右タップ／◀▶でページ送り・再生中は自動譜めくり）"
              className={`inline-flex h-6 items-center gap-0.5 rounded-md px-1 text-[10px] font-bold whitespace-nowrap transition active:scale-95 lg:px-2 lg:text-[11px] ${
                standViewMode === 'page'
                  ? 'bg-stone-900 text-white shadow-2xs'
                  : 'text-stone-600 hover:bg-white'
              }`}
            >
              <BookOpen className="hidden h-3 w-3 lg:block" />
              <span>譜めくり</span>
            </button>
          </div>

          {wakeLockSupported && (
            <button
              type="button"
              onClick={onToggleWakeLock}
              aria-pressed={wakeLockEnabled}
              aria-label="画面スリープOFF"
              title={
                wakeLockEnabled
                  ? wakeLockActive
                    ? 'スリープOFF 有効（画面の消灯を防止中）'
                    : 'スリープOFF 有効'
                  : 'スリープOFF 無効（通常通りスリープ）'
              }
              className={`inline-flex h-7 shrink-0 items-center gap-0.5 rounded-lg border px-1 text-[10px] font-bold whitespace-nowrap transition active:scale-95 lg:gap-1 lg:px-2 lg:text-[11px] ${
                wakeLockEnabled
                  ? 'border-emerald-600 bg-emerald-600 text-white shadow-xs hover:bg-emerald-700'
                  : 'border-stone-300 bg-stone-300 text-white hover:bg-stone-400'
              }`}
            >
              <Sun className="h-3.5 w-3.5" />
              <span>スリープOFF</span>
            </button>
          )}

          <button
            type="button"
            onClick={onPrint}
            aria-label="楽譜を印刷またはPDF保存"
            className="inline-flex h-7 shrink-0 items-center gap-0.5 rounded-lg border border-stone-800 bg-stone-900 px-1 text-[11px] font-bold whitespace-nowrap text-white shadow-xs transition hover:bg-stone-800 active:scale-[0.98] lg:gap-1 lg:px-2"
          >
            <Printer className="h-3.5 w-3.5" />
            <span className="xl:hidden">印刷</span>
            <span className="hidden xl:inline">印刷/PDF</span>
          </button>
        </div>
      </div>
    </header>
  );
};
