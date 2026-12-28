import React, { useEffect, useState } from 'react';
import { Copy, Download, FilePlus2, FolderOpen, Save, Trash2, X } from 'lucide-react';
import { buildMidiFilename } from '../music/midiExport';
import { getKeySignatureOption } from '../music/pitchUtils';
import type { Song } from '../types/music';

interface SongLibraryDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  currentSong: Song;
  hasUnsavedChanges: boolean;
  savedSongs: Song[];
  onSaveCurrent: (title: string) => void;
  onSaveCopyAs: (newTitle: string) => void;
  onOpenSong: (song: Song) => void;
  onDeleteSong: (id: string) => void;
  onNewSong: () => void;
  onExportMidi: (song: Song) => void;
}

function formatUpdatedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('ja-JP', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const SongLibraryDrawer: React.FC<SongLibraryDrawerProps> = ({
  isOpen,
  onClose,
  currentSong,
  hasUnsavedChanges,
  savedSongs,
  onSaveCurrent,
  onSaveCopyAs,
  onOpenSong,
  onDeleteSong,
  onNewSong,
  onExportMidi,
}) => {
  const [titleInput, setTitleInput] = useState(currentSong.title);
  const [copyTitleInput, setCopyTitleInput] = useState(`${currentSong.title} のコピー`);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [exportFeedback, setExportFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setTitleInput(currentSong.title);
    setCopyTitleInput(`${currentSong.title || '無題の曲'} のコピー`);
    setConfirmDeleteId(null);
    setExportFeedback(null);
  }, [isOpen, currentSong.id, currentSong.title]);

  useEffect(() => {
    if (!exportFeedback) return;
    const timer = window.setTimeout(() => setExportFeedback(null), 2500);
    return () => window.clearTimeout(timer);
  }, [exportFeedback]);

  useEffect(() => {
    if (!confirmDeleteId) return;
    const timer = window.setTimeout(() => setConfirmDeleteId(null), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmDeleteId]);

  if (!isOpen) return null;

  const isCurrentSaved = savedSongs.some((s) => s.id === currentSong.id);
  const currentNoteCount =
    currentSong.tracks.melody.length + currentSong.tracks.leftHand.length;

  const handleExportSong = (target: Song) => {
    onExportMidi(target);
    setExportFeedback(`「${buildMidiFilename(target.title)}」を書き出しました`);
  };

  const handleSaveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveCurrent(titleInput);
  };

  const handleCopySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveCopyAs(copyTitleInput);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex bg-stone-900/40 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="曲の保存と呼び出し"
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-md flex-col border-r border-stone-200 bg-[#faf8f5] shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-stone-200 bg-white px-4 py-3">
          <div className="flex items-center gap-2">
            <FolderOpen className="h-5 w-5 text-stone-700" />
            <h2 className="text-base font-bold text-stone-800">曲の保存・呼び出し</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-stone-600 transition hover:bg-stone-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="piano-scroll flex-1 space-y-4 overflow-y-auto p-4">
          {/* Current Song Actions */}
          <section className="rounded-2xl border border-stone-200 bg-white p-3.5 shadow-2xs">
            <div className="mb-2.5 flex items-center justify-between">
              <h3 className="text-xs font-bold text-stone-500">編集中の曲</h3>
              {hasUnsavedChanges ? (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                  未保存の変更あり
                </span>
              ) : isCurrentSaved ? (
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                  保存済み
                </span>
              ) : null}
            </div>

            <form onSubmit={handleSaveSubmit} className="mb-3 space-y-2">
              <label className="block text-xs font-semibold text-stone-700">
                曲名
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  placeholder="曲の名前を入力"
                  className="h-10 min-w-0 flex-1 rounded-xl border border-stone-200 bg-stone-50 px-3 text-sm font-semibold text-stone-800 outline-hidden focus:border-blue-400 focus:bg-white"
                />
                <button
                  type="submit"
                  className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-stone-900 px-3.5 text-xs font-bold text-white transition hover:bg-stone-800 active:scale-[0.98]"
                >
                  <Save className="h-4 w-4" />
                  <span>名前をつけて保存</span>
                </button>
              </div>
            </form>

            <form onSubmit={handleCopySubmit} className="mb-3 space-y-2 border-t border-stone-100 pt-3">
              <label className="block text-xs font-semibold text-stone-700">
                別名でコピーを保存
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={copyTitleInput}
                  onChange={(e) => setCopyTitleInput(e.target.value)}
                  placeholder="コピー先の曲名"
                  className="h-10 min-w-0 flex-1 rounded-xl border border-stone-200 bg-stone-50 px-3 text-sm text-stone-800 outline-hidden focus:border-blue-400 focus:bg-white"
                />
                <button
                  type="submit"
                  className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 text-xs font-bold text-stone-700 transition hover:bg-stone-50 active:scale-[0.98]"
                >
                  <Copy className="h-4 w-4" />
                  <span>コピーを別名で保存</span>
                </button>
              </div>
            </form>

            <div className="space-y-2 border-t border-stone-100 pt-3">
              <button
                type="button"
                onClick={() =>
                  handleExportSong({
                    ...currentSong,
                    title: titleInput.trim() || currentSong.title,
                  })
                }
                disabled={currentNoteCount === 0}
                className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 text-xs font-bold text-indigo-800 transition hover:bg-indigo-100 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Download className="h-4 w-4" />
                <span>MIDI書き出し（.mid）</span>
              </button>
              <p className="text-center text-[10px] text-stone-500">
                GarageBand・MuseScore など他の音楽アプリへ渡せます
              </p>
              {exportFeedback && (
                <p
                  role="status"
                  className="rounded-lg bg-emerald-50 px-2.5 py-1.5 text-center text-[11px] font-semibold text-emerald-800 ring-1 ring-emerald-200"
                >
                  {exportFeedback}
                </p>
              )}
            </div>
          </section>

          {/* Standalone New Song Box */}
          <section className="rounded-2xl border border-stone-200 bg-white p-3.5 shadow-2xs">
            <h3 className="mb-2 text-xs font-bold text-stone-500">新規作成</h3>
            <button
              type="button"
              onClick={() => {
                onNewSong();
                onClose();
              }}
              className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-stone-300 bg-stone-50 text-xs font-bold text-stone-700 transition hover:bg-stone-100 active:scale-[0.98]"
            >
              <FilePlus2 className="h-4 w-4" />
              <span>新しい曲を作る</span>
            </button>
          </section>

          {/* Saved Songs List */}
          <section className="space-y-2">
            <div className="flex items-center justify-between px-1">
              <h3 className="text-xs font-bold text-stone-600">
                保存した曲一覧（{savedSongs.length}曲）
              </h3>
              <span className="text-[11px] text-stone-400">
                ブラウザ内に自動保存されます
              </span>
            </div>

            {savedSongs.length === 0 ? (
              <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center text-xs text-stone-500">
                まだ保存された曲はありません。
                <br />
                音を入力すると自動保存されます。上の「名前をつけて保存」やツールバーの「保存」からも残せます。
              </div>
            ) : (
              <ul className="space-y-2">
                {savedSongs.map((item) => {
                  const isCurrent = item.id === currentSong.id;
                  const noteCount =
                    item.tracks.melody.length + item.tracks.leftHand.length;
                  const keyLabel = getKeySignatureOption(item.keySignature).shortLabel;
                  const isDeleting = confirmDeleteId === item.id;

                  return (
                    <li
                      key={item.id}
                      className={`rounded-2xl border bg-white p-3 shadow-2xs transition ${
                        isCurrent
                          ? 'border-blue-300 ring-1 ring-blue-200'
                          : 'border-stone-200'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-sm font-bold text-stone-800">
                              {item.title}
                            </span>
                            {isCurrent && (
                              <span className="shrink-0 rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-800">
                                編集中
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-stone-500">
                            <span>{keyLabel}</span>
                            <span>BPM {item.tempo}</span>
                            <span>{item.measureCount}小節</span>
                            <span>{noteCount}音</span>
                            <span>{formatUpdatedAt(item.updatedAt)}</span>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              onOpenSong(item);
                              onClose();
                            }}
                            className="inline-flex h-9 items-center rounded-xl bg-blue-600 px-2.5 text-xs font-bold text-white transition hover:bg-blue-700 active:scale-95"
                          >
                            開く
                          </button>
                          <button
                            type="button"
                            onClick={() => handleExportSong(item)}
                            disabled={noteCount === 0}
                            aria-label={`${item.title}をMIDI書き出し`}
                            title="MIDIファイル（.mid）として書き出し"
                            className="inline-flex h-9 items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-2 text-xs font-bold text-indigo-800 transition hover:bg-indigo-100 active:scale-95 disabled:cursor-not-allowed disabled:opacity-45"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>MIDI</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (!isDeleting) {
                                setConfirmDeleteId(item.id);
                                return;
                              }
                              setConfirmDeleteId(null);
                              onDeleteSong(item.id);
                            }}
                            aria-label={`${item.title}を削除`}
                            className={`inline-flex h-9 items-center gap-1 rounded-xl border px-2 text-xs font-bold transition active:scale-95 ${
                              isDeleting
                                ? 'border-red-500 bg-red-600 text-white hover:bg-red-700'
                                : 'border-stone-200 bg-white text-stone-600 hover:bg-rose-50 hover:text-rose-700'
                            }`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>{isDeleting ? '確認' : '削除'}</span>
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
};
