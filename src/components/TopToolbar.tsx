import React, { useEffect, useState } from 'react';
import {
  Check,
  FilePlus2,
  FolderOpen,
  Music,
  Play,
  Redo2,
  Repeat,
  RotateCcw,
  Save,
  Smartphone,
  Square,
  Trash2,
  Undo2,
  Volume2,
  VolumeX,
} from 'lucide-react';

interface TopToolbarProps {
  title: string;
  onTitleChange: (title: string) => void;
  savedCount: number;
  isSavedInLibrary: boolean;
  hasUnsavedChanges: boolean;
  saveFeedback: string | null;
  onNewSong: () => void;
  onOpenLibrary: () => void;
  onQuickSave: () => void;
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
  onClearSong: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  hasNotes: boolean;
  isSampledPianoReady: boolean;
  showOfflineGuideButton?: boolean;
  onOpenOfflineGuide?: () => void;
}

export const TopToolbar: React.FC<TopToolbarProps> = ({
  title,
  onTitleChange,
  savedCount,
  isSavedInLibrary,
  hasUnsavedChanges,
  saveFeedback,
  onNewSong,
  onOpenLibrary,
  onQuickSave,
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
  onClearSong,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  hasNotes,
  isSampledPianoReady,
  showOfflineGuideButton = false,
  onOpenOfflineGuide,
}) => {
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    if (!confirmClear) return;
    const timer = window.setTimeout(() => setConfirmClear(false), 3000);
    return () => window.clearTimeout(timer);
  }, [confirmClear]);

  const handleClearClick = () => {
    if (!hasNotes) return;
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    setConfirmClear(false);
    onClearSong();
  };

  const isSavedUpToDate =
    (isSavedInLibrary && !hasUnsavedChanges) || Boolean(saveFeedback);

  return (
    <header className="shrink-0 border-b border-stone-200 bg-white/95 px-1.5 py-1 shadow-xs backdrop-blur-xs lg:px-3">
      <div className="piano-scroll flex flex-nowrap items-center justify-between gap-1 overflow-x-auto lg:gap-1.5">
        {/* Left: New + Library + Song Title + Save + Clear + Undo/Redo */}
        <div className="flex shrink-0 items-center gap-0.5 lg:gap-1">
          <div
            className="hidden items-center gap-1.5 pr-0.5 lg:flex"
            title={`PianoSketch (${isSampledPianoReady ? 'グランドピアノ音源' : '内蔵ピアノ音源'})`}
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-stone-800 text-amber-200 shadow-xs">
              <Music className="h-4 w-4" />
            </span>
            <div className="hidden leading-tight xl:block">
              <div className="text-xs font-bold tracking-tight text-stone-800">
                PianoSketch
              </div>
              <div className="text-[9px] font-medium text-stone-500">
                {isSampledPianoReady ? 'グランドピアノ音源' : '内蔵ピアノ音源'}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onNewSong}
            aria-label="新しい曲を作成"
            title="新しい曲を作成"
            className="inline-flex h-7 shrink-0 items-center gap-0.5 rounded-lg border border-stone-200 bg-white px-1.5 text-[11px] font-bold whitespace-nowrap text-stone-700 transition hover:bg-stone-100 active:scale-[0.98] lg:gap-1 lg:px-2"
          >
            <FilePlus2 className="h-3.5 w-3.5 text-stone-600" />
            <span>新規</span>
          </button>

          <button
            type="button"
            onClick={onOpenLibrary}
            aria-label="保存した曲一覧を開く"
            className="inline-flex h-7 shrink-0 items-center gap-0.5 rounded-lg border border-stone-200 bg-stone-50 px-1.5 text-[11px] font-bold whitespace-nowrap text-stone-700 transition hover:bg-stone-100 active:scale-[0.98] lg:gap-1 lg:px-2"
          >
            <FolderOpen className="h-3.5 w-3.5 text-stone-600" />
            <span>曲一覧</span>
            {savedCount > 0 && (
              <span className="rounded-full bg-stone-200 px-1 text-[10px] font-bold text-stone-700 lg:px-1.5">
                {savedCount}
              </span>
            )}
          </button>

          <input
            type="text"
            value={title}
            onChange={(e) => onTitleChange(e.target.value)}
            aria-label="曲のタイトル"
            placeholder="曲のタイトル"
            className="h-7 w-[70px] rounded-lg border border-stone-200 bg-stone-50 px-1.5 text-xs font-semibold text-stone-800 outline-hidden transition focus:border-blue-400 focus:bg-white lg:w-32 lg:px-2"
          />

          <button
            type="button"
            onClick={onQuickSave}
            aria-label={
              isSavedUpToDate
                ? '保存済（クリックで明示的に保存）'
                : '曲を保存'
            }
            title={
              isSavedUpToDate
                ? '自動保存または手動保存済み（クリックで再保存）'
                : '明示的に保存'
            }
            className={`relative inline-flex h-7 shrink-0 items-center gap-0.5 rounded-lg border px-1.5 text-[11px] font-bold whitespace-nowrap transition active:scale-[0.98] lg:gap-1 lg:px-2 ${
              isSavedUpToDate
                ? saveFeedback
                  ? 'border-emerald-400 bg-emerald-100 text-emerald-900 ring-1 ring-emerald-300'
                  : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                : hasUnsavedChanges
                  ? 'border-blue-500 bg-blue-600 text-white hover:bg-blue-700'
                  : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-100'
            }`}
          >
            {isSavedUpToDate ? (
              <>
                <Check className="h-3.5 w-3.5" />
                <span>保存済</span>
              </>
            ) : (
              <>
                <Save className="h-3.5 w-3.5" />
                <span>保存</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleClearClick}
            disabled={!hasNotes}
            aria-label="曲をクリア"
            title="入力した音をすべてクリア"
            className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border px-1.5 text-[11px] font-semibold whitespace-nowrap transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 lg:px-2 ${
              confirmClear
                ? 'border-red-400 bg-red-600 text-white hover:bg-red-700'
                : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-100'
            }`}
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span className={confirmClear ? 'inline' : 'hidden lg:inline'}>
              {confirmClear ? '再押' : 'クリア'}
            </span>
          </button>

          <div className="flex shrink-0 items-center gap-0.5 rounded-lg border border-stone-200 bg-stone-50 p-0.5">
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              aria-label="元に戻す"
              title="元に戻す (⌘Z)"
              className="flex h-6 w-6 items-center justify-center rounded-md text-stone-700 transition hover:bg-white active:scale-95 disabled:cursor-not-allowed disabled:opacity-35 lg:w-7"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              aria-label="やり直す"
              title="やり直す (⇧⌘Z)"
              className="flex h-6 w-6 items-center justify-center rounded-md text-stone-700 transition hover:bg-white active:scale-95 disabled:cursor-not-allowed disabled:opacity-35 lg:w-7"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Center: Transport + Tempo */}
        <div className="flex shrink-0 items-center gap-0.5 lg:gap-1">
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

          {/* Tempo control */}
          <div className="flex h-7 items-center gap-0.5 rounded-lg border border-stone-200 bg-stone-50 px-1">
            <button
              type="button"
              onClick={() => onTempoChange(Math.max(40, tempo - 5))}
              aria-label="テンポを下げる"
              className="flex h-6 w-5 items-center justify-center rounded-md bg-white text-xs font-bold text-stone-700 shadow-2xs hover:bg-stone-100 active:scale-95 lg:w-6"
            >
              −
            </button>
            <div className="flex min-w-[30px] flex-col items-center leading-none lg:min-w-[36px]">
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
            <input
              type="range"
              min={40}
              max={180}
              step={1}
              value={tempo}
              onChange={(e) => onTempoChange(Number(e.target.value))}
              aria-label="テンポスライダー"
              className="hidden h-2 w-16 cursor-pointer accent-stone-800 2xl:block"
            />
          </div>
        </div>

        {/* Right: Offline Guide Trigger + Per-Part Playback Toggles */}
        <div className="flex shrink-0 items-center gap-0.5 lg:gap-1">
          {showOfflineGuideButton && onOpenOfflineGuide && (
            <button
              type="button"
              onClick={onOpenOfflineGuide}
              aria-label="オフライン利用手順を表示"
              title="iPad でオフラインで使う手順"
              className="inline-flex h-7 shrink-0 items-center gap-0.5 rounded-lg border border-sky-200 bg-sky-50 px-1.5 text-[11px] font-bold whitespace-nowrap text-sky-800 transition hover:bg-sky-100 active:scale-[0.98] lg:gap-1 lg:px-2"
            >
              <Smartphone className="h-3.5 w-3.5 text-sky-600" />
              <span className="hidden xl:inline">オフライン手順</span>
              <span className="hidden lg:inline xl:hidden">手順</span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleMelody}
            aria-pressed={melodyEnabled}
            className={`inline-flex h-7 items-center gap-0.5 rounded-lg border px-1.5 text-[11px] font-bold whitespace-nowrap transition active:scale-[0.98] lg:gap-1 lg:px-2 ${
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
            className={`inline-flex h-7 items-center gap-0.5 rounded-lg border px-1.5 text-[11px] font-bold whitespace-nowrap transition active:scale-[0.98] lg:gap-1 lg:px-2 ${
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
            className={`inline-flex h-7 items-center gap-0.5 rounded-lg border px-1.5 text-[11px] font-bold whitespace-nowrap transition active:scale-[0.98] lg:gap-1 lg:px-2 ${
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
      </div>
    </header>
  );
};
