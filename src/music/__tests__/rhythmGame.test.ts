import { describe, expect, it } from 'vitest';
import {
  computeDragScrollStep,
  computeKeyboardLayout,
  computeSongKeyboardRange,
  formatGameNoteLabel,
  projectHighwayPoint,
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

  it('projects highway points straight down with constant speed and scale = 1', () => {
    expect(projectHighwayPoint(180, 0, 800, 420)).toEqual({
      x: 180,
      y: 0,
      scale: 1,
    });
    expect(projectHighwayPoint(180, 0.5, 800, 420)).toEqual({
      x: 180,
      y: 210,
      scale: 1,
    });
    expect(projectHighwayPoint(180, 1, 800, 420)).toEqual({
      x: 180,
      y: 420,
      scale: 1,
    });
    expect(projectHighwayPoint(700, 0.25, 800, 400)).toEqual({
      x: 700,
      y: 100,
      scale: 1,
    });
  });

  it('computes vertical drag scroll steps proportionally and clamps to song bounds', () => {
    // 2 measures = 32 steps over 320px -> 10px per step
    expect(
      computeDragScrollStep({
        startStep: 0,
        deltaY: 160,
        highwayHeight: 320,
        lookaheadSteps: 32,
        maxStep: 128,
      })
    ).toBeCloseTo(16, 6);

    // Upward drag rewinds
    expect(
      computeDragScrollStep({
        startStep: 32,
        deltaY: -100,
        highwayHeight: 320,
        lookaheadSteps: 32,
        maxStep: 128,
      })
    ).toBeCloseTo(22, 6);

    // Clamps to [0, maxStep]
    expect(
      computeDragScrollStep({
        startStep: 4,
        deltaY: -200,
        highwayHeight: 320,
        lookaheadSteps: 32,
        maxStep: 128,
      })
    ).toBe(0);
    expect(
      computeDragScrollStep({
        startStep: 120,
        deltaY: 400,
        highwayHeight: 320,
        lookaheadSteps: 32,
        maxStep: 128,
      })
    ).toBe(128);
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
});
