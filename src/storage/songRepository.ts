import { generateNoteId } from '../music/pitchUtils';
import type { NoteEvent, Song } from '../types/music';

const DB_NAME = 'piano-sketch-db';
const DB_VERSION = 1;
const STORE_NAME = 'songs';
const LAST_SONG_ID_KEY = 'piano-sketch:last-song-id';
const FALLBACK_STORAGE_KEY = 'piano-sketch:fallback-songs';

// In-memory store used when neither IndexedDB nor localStorage exists (e.g., Node Vitest)
const memoryStore = new Map<string, Song>();

function cloneSong(song: Song): Song {
  return {
    ...song,
    timeSignature: { ...song.timeSignature },
    tracks: {
      melody: song.tracks.melody.map((n) => ({ ...n })),
      leftHand: song.tracks.leftHand.map((n) => ({ ...n })),
    },
    arrangementMeta: song.arrangementMeta
      ? {
          ...song.arrangementMeta,
          chordsByMeasure: [...song.arrangementMeta.chordsByMeasure],
          lockedMeasures: song.arrangementMeta.lockedMeasures
            ? [...song.arrangementMeta.lockedMeasures]
            : undefined,
        }
      : undefined,
  };
}

function sortSongsNewestFirst(songs: Song[]): Song[] {
  return [...songs].sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt)
  );
}

function hasIndexedDB(): boolean {
  return typeof globalThis.indexedDB !== 'undefined';
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = globalThis.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'));
  });
}

function getSafeLocalStorage(): globalThis.Storage | null {
  try {
    const ls = globalThis.localStorage;
    if (ls && typeof ls.getItem === 'function' && typeof ls.setItem === 'function') {
      ls.getItem(LAST_SONG_ID_KEY);
      return ls;
    }
  } catch {
    // Node experimental localStorage without --localstorage-file or restricted browser context
  }
  return null;
}

function readFallbackMap(): Map<string, Song> {
  const ls = getSafeLocalStorage();
  if (ls) {
    try {
      const raw = ls.getItem(FALLBACK_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Song[];
        return new Map(parsed.map((s) => [s.id, s]));
      }
    } catch {
      // ignore storage errors
    }
  }
  return memoryStore;
}

function writeFallbackMap(map: Map<string, Song>): void {
  const ls = getSafeLocalStorage();
  if (ls) {
    try {
      ls.setItem(FALLBACK_STORAGE_KEY, JSON.stringify(Array.from(map.values())));
    } catch {
      // ignore storage errors
    }
  }
  if (map !== memoryStore) {
    memoryStore.clear();
    for (const [k, v] of map.entries()) {
      memoryStore.set(k, v);
    }
  }
}

export async function listSavedSongs(): Promise<Song[]> {
  if (!hasIndexedDB()) {
    return sortSongsNewestFirst(
      Array.from(readFallbackMap().values()).map(cloneSong)
    );
  }

  try {
    const db = await openDatabase();
    return await new Promise<Song[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = (req.result as Song[] | undefined) ?? [];
        resolve(sortSongsNewestFirst(rows.map(cloneSong)));
      };
      req.onerror = () => reject(req.error ?? new Error('Failed to list songs'));
      tx.oncomplete = () => db.close();
    });
  } catch {
    return sortSongsNewestFirst(
      Array.from(readFallbackMap().values()).map(cloneSong)
    );
  }
}

export async function getSavedSong(id: string): Promise<Song | null> {
  if (!hasIndexedDB()) {
    const found = readFallbackMap().get(id);
    return found ? cloneSong(found) : null;
  }

  try {
    const db = await openDatabase();
    return await new Promise<Song | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(id);
      req.onsuccess = () => {
        const found = req.result as Song | undefined;
        resolve(found ? cloneSong(found) : null);
      };
      req.onerror = () => reject(req.error ?? new Error('Failed to load song'));
      tx.oncomplete = () => db.close();
    });
  } catch {
    const found = readFallbackMap().get(id);
    return found ? cloneSong(found) : null;
  }
}

export async function saveSongToLibrary(song: Song): Promise<Song> {
  const normalizedTitle = song.title.trim() || '無題の曲';
  const copy = cloneSong({
    ...song,
    title: normalizedTitle,
    updatedAt: new Date().toISOString(),
  });

  if (!hasIndexedDB()) {
    const map = readFallbackMap();
    map.set(copy.id, copy);
    writeFallbackMap(map);
    return cloneSong(copy);
  }

  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(copy);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error ?? new Error('Failed to save song'));
      tx.oncomplete = () => db.close();
    });
  } catch {
    const map = readFallbackMap();
    map.set(copy.id, copy);
    writeFallbackMap(map);
  }

  return cloneSong(copy);
}

function cloneTrackNotesWithNewIds(notes: NoteEvent[]): NoteEvent[] {
  return notes.map((n) => ({
    ...n,
    id: generateNoteId(),
  }));
}

export async function saveSongCopyAs(song: Song, newTitle: string): Promise<Song> {
  const now = new Date().toISOString();
  const resolvedTitle = newTitle.trim() || `${song.title.trim() || '無題の曲'} のコピー`;
  const cloned = cloneSong({
    ...song,
    id: generateNoteId(),
    title: resolvedTitle,
    createdAt: now,
    updatedAt: now,
    tracks: {
      melody: cloneTrackNotesWithNewIds(song.tracks.melody),
      leftHand: cloneTrackNotesWithNewIds(song.tracks.leftHand),
    },
  });

  return saveSongToLibrary(cloned);
}

export async function deleteSavedSong(id: string): Promise<void> {
  if (!hasIndexedDB()) {
    const map = readFallbackMap();
    map.delete(id);
    writeFallbackMap(map);
    return;
  }

  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error ?? new Error('Failed to delete song'));
      tx.oncomplete = () => db.close();
    });
  } catch {
    const map = readFallbackMap();
    map.delete(id);
    writeFallbackMap(map);
  }
}

export function getLastOpenedSongId(): string | null {
  const ls = getSafeLocalStorage();
  if (!ls) return null;
  try {
    return ls.getItem(LAST_SONG_ID_KEY);
  } catch {
    return null;
  }
}

export function setLastOpenedSongId(id: string | null): void {
  const ls = getSafeLocalStorage();
  if (!ls) return;
  try {
    if (id) {
      ls.setItem(LAST_SONG_ID_KEY, id);
    } else {
      ls.removeItem(LAST_SONG_ID_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function shouldAutoSaveSong(song: Song, isAlreadySaved: boolean): boolean {
  if (isAlreadySaved) return true;
  if (song.tracks.melody.length > 0 || song.tracks.leftHand.length > 0) {
    return true;
  }
  const trimmedTitle = song.title.trim();
  if (trimmedTitle !== '' && trimmedTitle !== '無題の曲') {
    return true;
  }
  if (song.keySignature !== 'C') return true;
  if (song.tempo !== 100) return true;
  if (song.measureCount !== 8) return true;
  return false;
}

export function clearMemorySongStoreForTests(): void {
  memoryStore.clear();
}
