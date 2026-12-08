import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptySong } from '../../music/sampleSongs';
import {
  clearMemorySongStoreForTests,
  deleteSavedSong,
  getSavedSong,
  listSavedSongs,
  saveSongCopyAs,
  saveSongToLibrary,
  shouldAutoSaveSong,
} from '../songRepository';

describe('songRepository', () => {
  beforeEach(() => {
    clearMemorySongStoreForTests();
  });

  it('saves, lists newest first, and loads songs by id', async () => {
    const s1 = createEmptySong('最初の曲');
    s1.tracks.melody.push({
      id: 'n1',
      pitch: 60,
      startStep: 0,
      durationSteps: 4,
      velocity: 92,
    });
    const saved1 = await saveSongToLibrary(s1);

    await new Promise((r) => setTimeout(r, 5));

    const s2 = createEmptySong('二番目の曲');
    s2.keySignature = 'G';
    const saved2 = await saveSongToLibrary(s2);

    const list = await listSavedSongs();
    expect(list.map((s) => s.title)).toEqual(['二番目の曲', '最初の曲']);

    const loaded = await getSavedSong(saved1.id);
    expect(loaded).not.toBeNull();
    expect(loaded!.title).toBe('最初の曲');
    expect(loaded!.tracks.melody).toHaveLength(1);

    const loaded2 = await getSavedSong(saved2.id);
    expect(loaded2?.keySignature).toBe('G');
  });

  it('normalizes empty title and copies songs independently with saveSongCopyAs', async () => {
    const orig = createEmptySong('   ');
    orig.tracks.melody.push({
      id: 'orig-note',
      pitch: 64,
      startStep: 0,
      durationSteps: 8,
      velocity: 92,
    });
    const savedOrig = await saveSongToLibrary(orig);
    expect(savedOrig.title).toBe('無題の曲');

    const copy = await saveSongCopyAs(savedOrig, '別バージョン');
    expect(copy.id).not.toBe(savedOrig.id);
    expect(copy.title).toBe('別バージョン');
    expect(copy.tracks.melody).toHaveLength(1);
    expect(copy.tracks.melody[0].id).not.toBe(savedOrig.tracks.melody[0].id);

    const list = await listSavedSongs();
    expect(list).toHaveLength(2);
  });

  it('deletes saved songs cleanly', async () => {
    const s1 = await saveSongToLibrary(createEmptySong('消す曲'));
    expect(await listSavedSongs()).toHaveLength(1);

    await deleteSavedSong(s1.id);
    expect(await listSavedSongs()).toHaveLength(0);
    expect(await getSavedSong(s1.id)).toBeNull();
  });

  it('determines auto-save eligibility cleanly without saving pristine blank songs', () => {
    const blank = createEmptySong();
    expect(shouldAutoSaveSong(blank, false)).toBe(false);

    // Already saved songs stay eligible for auto-save even if notes are emptied
    expect(shouldAutoSaveSong(blank, true)).toBe(true);

    const withNote = createEmptySong();
    withNote.tracks.melody.push({
      id: 'm1',
      pitch: 60,
      startStep: 0,
      durationSteps: 4,
      velocity: 92,
    });
    expect(shouldAutoSaveSong(withNote, false)).toBe(true);

    const renamed = createEmptySong('自作メロディ');
    expect(shouldAutoSaveSong(renamed, false)).toBe(true);

    const changedKey = createEmptySong();
    changedKey.keySignature = 'G';
    expect(shouldAutoSaveSong(changedKey, false)).toBe(true);

    const changedTempo = createEmptySong();
    changedTempo.tempo = 120;
    expect(shouldAutoSaveSong(changedTempo, false)).toBe(true);

    const changedMeasures = createEmptySong();
    changedMeasures.measureCount = 12;
    expect(shouldAutoSaveSong(changedMeasures, false)).toBe(true);
  });
});
