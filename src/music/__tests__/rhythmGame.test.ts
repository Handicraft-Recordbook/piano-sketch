import { describe, expect, it } from 'vitest';
import {
  computeKeyboardLayout,
  computeSongKeyboardRange,
  evaluateNoteHit,
  formatGameNoteLabel,
  projectHighwayPoint,
  type GameNoteItem,
} from '../rhythmGame';

describe('rhythmGame', () => {
  it('computes keyboard range for full, empty, narrow, and wide songs', () => {
    expect(
      computeSongKeyboardRange({ tracks: { melody: [], leftHand: [] } }, 'full')
    ).toEqual({ min: 36, max: 96 });

    expect(
      computeSongKeyboardRange({ tracks: { melody: [], leftHand: [] } }, 'auto')
    ).toEqual({ min: 48, max: 84 });

    // Narrow single-note melody expands to at least 2 octaves (24 semitones)
    const narrow = computeSongKeyboardRange(
      {
        tracks: {
          melody: [{ id: 'n1', pitch: 65, startStep: 0, durationSteps: 4, velocity: 90 }],
          leftHand: [],
        },
      },
      'auto'
    );
    expect(narrow.max - narrow.min).toBeGreaterThanOrEqual(24);
    expect(narrow.min).toBeGreaterThanOrEqual(36);
    expect(narrow.max).toBeLessThanOrEqual(96);

    // Wide song clamps cleanly to [36, 96]
    const wide = computeSongKeyboardRange(
      {
        tracks: {
          melody: [{ id: 'hi', pitch: 96, startStep: 0, durationSteps: 4, velocity: 90 }],
          leftHand: [{ id: 'lo', pitch: 36, startStep: 0, durationSteps: 4, velocity: 80 }],
        },
      },
      'auto'
    );
    expect(wide).toEqual({ min: 36, max: 96 });
  });

  it('lays out white keys contiguously and places black keys within bounds', () => {
    const layout = computeKeyboardLayout(48, 72, 700); // C3..C5 = 15 white keys
    expect(layout.whiteKeyCount).toBe(15);

    const whites = layout.keys.filter((k) => !k.isBlack);
    const blacks = layout.keys.filter((k) => k.isBlack);
    expect(whites).toHaveLength(15);
    expect(blacks).toHaveLength(10);

    // White keys tile [0, totalWidth] with zero gaps
    expect(whites[0].x).toBeCloseTo(0, 6);
    for (let i = 1; i < whites.length; i++) {
      expect(whites[i].x).toBeCloseTo(whites[i - 1].x + whites[i - 1].width, 6);
    }
    const lastWhite = whites[whites.length - 1];
    expect(lastWhite.x + lastWhite.width).toBeCloseTo(700, 6);

    // C flags accurate
    expect(layout.keyByMidi.get(48)?.isC).toBe(true);
    expect(layout.keyByMidi.get(60)?.isC).toBe(true);
    expect(layout.keyByMidi.get(72)?.isC).toBe(true);
    expect(layout.keyByMidi.get(62)?.isC).toBe(false);

    // Black keys sit inside [0, totalWidth] and straddle the seam between neighbor white keys
    for (const bk of blacks) {
      expect(bk.x).toBeGreaterThanOrEqual(0);
      expect(bk.x + bk.width).toBeLessThanOrEqual(700);
      const prevWhite = layout.keyByMidi.get(bk.midi - 1);
      const nextWhite = layout.keyByMidi.get(bk.midi + 1);
      expect(prevWhite).toBeDefined();
      expect(nextWhite).toBeDefined();
      expect(bk.centerX).toBeGreaterThan(prevWhite!.centerX);
      expect(bk.centerX).toBeLessThan(nextWhite!.centerX);
    }
  });

  it('projects highway points with exact hit-line alignment at u = 1', () => {
    const atHit = projectHighwayPoint(180, 1, 800, 420);
    expect(atHit).toEqual({ x: 180, y: 420, scale: 1 });

    const leftTop = projectHighwayPoint(100, 0, 800, 420, 0.84);
    const rightTop = projectHighwayPoint(700, 0, 800, 420, 0.84);
    expect(leftTop.y).toBe(0);
    expect(rightTop.y).toBe(0);
    expect(leftTop.scale).toBeCloseTo(0.84, 6);
    expect(rightTop.scale).toBeCloseTo(0.84, 6);
    // Symmetric taper around width / 2 = 400
    expect(400 - leftTop.x).toBeCloseTo(rightTop.x - 400, 6);
    expect(leftTop.x).toBeGreaterThan(100);
    expect(rightTop.x).toBeLessThan(700);
  });

  it('formats note labels for CDE, solfege, and off modes', () => {
    expect(formatGameNoteLabel(60, 'off')).toBe('');
    expect(formatGameNoteLabel(60, 'cde')).toBe('C');
    expect(formatGameNoteLabel(60, 'cde', undefined, undefined, true)).toBe('C4');
    expect(formatGameNoteLabel(61, 'cde')).toBe('C♯');
    expect(formatGameNoteLabel(61, 'cde', undefined, 'F')).toBe('D♭');
    expect(formatGameNoteLabel(64, 'solfege')).toBe('ミ');
    expect(formatGameNoteLabel(70, 'solfege', undefined, 'F')).toBe('シ♭');
  });

  it('evaluates PERFECT, GREAT, GOOD, skips judged IDs, and rejects out-of-window taps', () => {
    // At BPM 120, TICKS_PER_BEAT=4 -> 1 step = 0.125s
    const notes: GameNoteItem[] = [
      { id: 'n1', pitch: 60, startStep: 8, durationSteps: 4, endStep: 12, part: 'melody' },
      { id: 'n2', pitch: 64, startStep: 12, durationSteps: 4, endStep: 16, part: 'melody' },
    ];
    const emptySet = new Set<string>();

    // delta = 0.0s -> PERFECT (100)
    expect(
      evaluateNoteHit({ pitch: 60, currentStep: 8, tempo: 120, notes, judgedIds: emptySet })
    ).toMatchObject({ noteId: 'n1', judgment: 'PERFECT', points: 100 });

    // delta = 1.2 * 0.125 = 0.15s -> GREAT (70)
    expect(
      evaluateNoteHit({ pitch: 60, currentStep: 9.2, tempo: 120, notes, judgedIds: emptySet })
    ).toMatchObject({ noteId: 'n1', judgment: 'GREAT', points: 70 });

    // delta = 2.2 * 0.125 = 0.275s -> GOOD (40)
    expect(
      evaluateNoteHit({ pitch: 60, currentStep: 10.2, tempo: 120, notes, judgedIds: emptySet })
    ).toMatchObject({ noteId: 'n1', judgment: 'GOOD', points: 40 });

    // Already judged -> null
    expect(
      evaluateNoteHit({
        pitch: 60,
        currentStep: 8,
        tempo: 120,
        notes,
        judgedIds: new Set(['n1']),
      })
    ).toBeNull();

    // Outside 0.32s window (3 * 0.125 = 0.375s) -> null
    expect(
      evaluateNoteHit({ pitch: 60, currentStep: 11, tempo: 120, notes, judgedIds: emptySet })
    ).toBeNull();
  });
});
