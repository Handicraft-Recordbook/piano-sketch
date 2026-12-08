import type { Song } from '../types/music';

export interface SongHistoryState {
  past: Song[];
  present: Song;
  future: Song[];
}

export const DEFAULT_MAX_HISTORY = 50;

export function createSongHistory(initialSong: Song): SongHistoryState {
  return {
    past: [],
    present: initialSong,
    future: [],
  };
}

export function commitSongChange(
  history: SongHistoryState,
  nextSong: Song,
  maxHistory = DEFAULT_MAX_HISTORY
): SongHistoryState {
  if (nextSong === history.present) return history;
  const nextPast = [...history.past, history.present];
  const trimmedPast =
    nextPast.length > maxHistory
      ? nextPast.slice(nextPast.length - maxHistory)
      : nextPast;
  return {
    past: trimmedPast,
    present: nextSong,
    future: [],
  };
}

export function replaceSongWithoutHistory(
  history: SongHistoryState,
  nextSong: Song
): SongHistoryState {
  return {
    ...history,
    present: nextSong,
  };
}

export function undoSongHistory(history: SongHistoryState): SongHistoryState {
  if (history.past.length === 0) return history;
  const previous = history.past[history.past.length - 1];
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
  };
}

export function redoSongHistory(history: SongHistoryState): SongHistoryState {
  if (history.future.length === 0) return history;
  const next = history.future[0];
  return {
    past: [...history.past, history.present],
    present: next,
    future: history.future.slice(1),
  };
}
