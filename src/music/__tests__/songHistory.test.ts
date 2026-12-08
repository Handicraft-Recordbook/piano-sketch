import { describe, expect, it } from 'vitest';
import { createEmptySong } from '../sampleSongs';
import {
  commitSongChange,
  createSongHistory,
  redoSongHistory,
  replaceSongWithoutHistory,
  undoSongHistory,
} from '../songHistory';

describe('songHistory', () => {
  it('supports commit, undo, redo, and branching future reset', () => {
    const s0 = createEmptySong('v0');
    const s1 = { ...s0, title: 'v1' };
    const s2 = { ...s0, title: 'v2' };
    const s3 = { ...s0, title: 'v3' };

    let h = createSongHistory(s0);
    expect(h.past).toHaveLength(0);
    expect(h.future).toHaveLength(0);

    h = commitSongChange(h, s1);
    h = commitSongChange(h, s2);
    expect(h.present.title).toBe('v2');
    expect(h.past).toHaveLength(2);

    h = undoSongHistory(h);
    expect(h.present.title).toBe('v1');
    expect(h.future).toHaveLength(1);

    h = redoSongHistory(h);
    expect(h.present.title).toBe('v2');
    expect(h.future).toHaveLength(0);

    h = undoSongHistory(h);
    h = commitSongChange(h, s3);
    expect(h.present.title).toBe('v3');
    expect(h.future).toHaveLength(0);
  });

  it('ignores undo/redo at boundaries and supports non-history replacement', () => {
    const s0 = createEmptySong('initial');
    let h = createSongHistory(s0);

    expect(undoSongHistory(h)).toBe(h);
    expect(redoSongHistory(h)).toBe(h);

    const renamed = { ...s0, title: 'typing...' };
    h = replaceSongWithoutHistory(h, renamed);
    expect(h.present.title).toBe('typing...');
    expect(h.past).toHaveLength(0);
  });

  it('caps past stack at maxHistory', () => {
    let h = createSongHistory(createEmptySong('0'));
    for (let i = 1; i <= 10; i++) {
      h = commitSongChange(h, { ...h.present, title: String(i) }, 5);
    }
    expect(h.past).toHaveLength(5);
    expect(h.past[0].title).toBe('5');
    expect(h.present.title).toBe('10');
  });
});
