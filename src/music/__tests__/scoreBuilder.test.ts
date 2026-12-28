import { describe, expect, it } from 'vitest';
import { createTwinkleSampleSong } from '../sampleSongs';
import {
  buildGrandStaffScore,
  buildPartMeasureItems,
  computePlaybackAutoScrollLeft,
  computeStandPages,
  computeStandScoreLines,
  computeSystemsPerPage,
  findPageIndexForMeasure,
  interpolateStandPlayheadX,
} from '../scoreBuilder';
import type { NoteEvent } from '../../types/music';

function makeNote(
  id: string,
  pitch: number,
  startStep: number,
  durationSteps: number,
  accidental?: NoteEvent['accidental']
): NoteEvent {
  return {
    id,
    pitch,
    startStep,
    durationSteps,
    velocity: 90,
    accidental,
  };
}

function sumTicks(items: ReturnType<typeof buildPartMeasureItems>): number {
  return items.reduce((acc, item) => acc + item.durationTicks, 0);
}

describe('scoreBuilder', () => {
  it('emits exact whole rest for empty measure', () => {
    const items = buildPartMeasureItems([], 0, 16);
    expect(sumTicks(items)).toBe(16);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      kind: 'rest',
      durationTicks: 16,
      vexDuration: 'w',
      dots: 0,
    });
  });

  it('fills trailing beats with readable rests for a single quarter note', () => {
    const items = buildPartMeasureItems([makeNote('n1', 60, 0, 4)], 0, 16);
    expect(sumTicks(items)).toBe(16);
    expect(items.map((x) => [x.kind, x.durationTicks, x.vexDuration])).toEqual([
      ['note', 4, 'q'],
      ['rest', 4, 'q'],
      ['rest', 8, 'h'],
    ]);
  });

  it('splits a note crossing a barline and sets ties on both measures', () => {
    const notes = [makeNote('cross', 64, 12, 8)]; // E4 from beat 4 of m0 to beat 2 of m1
    const m0 = buildPartMeasureItems(notes, 0, 16);
    const m1 = buildPartMeasureItems(notes, 1, 16);

    expect(sumTicks(m0)).toBe(16);
    expect(sumTicks(m1)).toBe(16);

    const lastM0 = m0[m0.length - 1];
    expect(lastM0.kind).toBe('note');
    expect(lastM0.durationTicks).toBe(4);
    expect(lastM0.tiedFromPrevPitches).toEqual([]);
    expect(lastM0.tiedToNextPitches).toEqual([64]);

    const firstM1 = m1[0];
    expect(firstM1.kind).toBe('note');
    expect(firstM1.durationTicks).toBe(4);
    expect(firstM1.tiedFromPrevPitches).toEqual([64]);
    expect(firstM1.tiedToNextPitches).toEqual([]);
  });

  it('merges simultaneous chord notes without ties', () => {
    const notes = [
      makeNote('c', 48, 0, 8),
      makeNote('g', 55, 0, 8),
      makeNote('e', 52, 0, 8),
    ];
    const m0 = buildPartMeasureItems(notes, 0, 16);
    expect(sumTicks(m0)).toBe(16);
    expect(m0[0].kind).toBe('note');
    expect(m0[0].pitches).toEqual([48, 52, 55]);
    expect(m0[0].tiedFromPrevPitches).toEqual([]);
    expect(m0[0].tiedToNextPitches).toEqual([]);
  });

  it('handles overlapping polyphony by splitting segments and tying held pitch', () => {
    const notes = [
      makeNote('c4_half', 60, 0, 8),
      makeNote('e4_q', 64, 4, 4),
    ];
    const m0 = buildPartMeasureItems(notes, 0, 16);
    expect(sumTicks(m0)).toBe(16);

    expect(m0[0]).toMatchObject({
      kind: 'note',
      durationTicks: 4,
      pitches: [60],
      tiedFromPrevPitches: [],
      tiedToNextPitches: [60],
    });
    expect(m0[1]).toMatchObject({
      kind: 'note',
      durationTicks: 4,
      pitches: [60, 64],
      tiedFromPrevPitches: [60],
      tiedToNextPitches: [],
    });
    expect(m0[2]).toMatchObject({
      kind: 'rest',
      durationTicks: 8,
    });
  });

  it('tracks measure accidentals and emits natural signs when returning to diatonic', () => {
    const notes = [
      makeNote('cs1', 61, 0, 4), // C#4 -> '#'
      makeNote('cs2', 61, 4, 4), // C#4 again -> null
      makeNote('cn', 60, 8, 4), // C4 natural -> 'n'
      makeNote('cs_next_bar', 61, 16, 4), // next measure C#4 -> '#'
    ];

    const m0 = buildPartMeasureItems(notes, 0, 16);
    expect(m0[0].displayAccidentals).toEqual(['#']);
    expect(m0[1].displayAccidentals).toEqual([null]);
    expect(m0[2].displayAccidentals).toEqual(['n']);

    const m1 = buildPartMeasureItems(notes, 1, 16);
    expect(m1[0].displayAccidentals).toEqual(['#']);
  });

  it('builds exact 16-tick measures for every bar of Twinkle sample song', () => {
    const song = createTwinkleSampleSong();
    const score = buildGrandStaffScore(song);

    expect(score).toHaveLength(song.measureCount);
    for (const measure of score) {
      expect(sumTicks(measure.trebleItems)).toBe(16);
      expect(sumTicks(measure.bassItems)).toBe(16);
    }
  });

  it('suppresses key-signature accidentals and emits naturals when cancelling them', () => {
    // G major has F# in key signature
    const gNotes = [
      makeNote('fs', 66, 0, 4), // F#4 -> null (in G key signature)
      makeNote('fn', 65, 4, 4), // F4 natural -> 'n'
    ];
    const gBar = buildPartMeasureItems(gNotes, 0, 16, 'G');
    expect(gBar[0].displayAccidentals).toEqual([null]);
    expect(gBar[1].displayAccidentals).toEqual(['n']);

    // F major has Bb in key signature
    const fNotes = [
      makeNote('bb', 70, 0, 4), // Bb4 -> null (in F key signature)
      makeNote('bn', 71, 4, 4), // B4 natural -> 'n'
    ];
    const fBar = buildPartMeasureItems(fNotes, 0, 16, 'F');
    expect(fBar[0].displayAccidentals).toEqual([null]);
    expect(fBar[1].displayAccidentals).toEqual(['n']);
  });

  it('computes justified Music Stand system lines for auto and explicit measures per line', () => {
    // Portrait-like usable width (~660px) -> auto selects 2 bars/line
    const portraitLines = computeStandScoreLines(8, 660, false, 'auto');
    expect(portraitLines).toHaveLength(4);
    expect(portraitLines.map((l) => l.endIdx - l.startIdx)).toEqual([2, 2, 2, 2]);
    for (const line of portraitLines) {
      expect(line.widths.reduce((a, b) => a + b, 0)).toBe(660);
    }

    // Landscape-like usable width (~850px) -> auto selects 4 bars/line
    const landscapeLines = computeStandScoreLines(8, 850, true, 'auto');
    expect(landscapeLines).toHaveLength(2);
    expect(landscapeLines[0].widths[0]).toBeGreaterThan(landscapeLines[0].widths[1]);
    for (const line of landscapeLines) {
      expect(line.widths.reduce((a, b) => a + b, 0)).toBe(850);
    }

    // Explicit 3 bars/line over 8 measures -> [3, 3, 2], covering measures 0..7
    const threePerLine = computeStandScoreLines(8, 751, false, 3);
    expect(threePerLine.map((l) => [l.startIdx, l.endIdx])).toEqual([
      [0, 3],
      [3, 6],
      [6, 8],
    ]);
    for (const line of threePerLine) {
      expect(line.widths.reduce((a, b) => a + b, 0)).toBe(751);
    }

    expect(computeStandScoreLines(0, 660, false, 'auto')).toEqual([]);

    // 6-accidental key allocates more first-measure signature width than 0-accidental C major
    const zeroAcc = computeStandScoreLines(4, 660, 0, 2);
    const sixAcc = computeStandScoreLines(4, 660, 6, 2);
    expect(sixAcc[0].widths[0]).toBeGreaterThan(zeroAcc[0].widths[0]);
    expect(sixAcc[0].widths.reduce((a, b) => a + b, 0)).toBe(660);
  });

  it('computes fixed-4-bar pagination and maps measures to pages accurately', () => {
    const lines = computeStandScoreLines(16, 840, 0, 4);
    expect(lines).toHaveLength(4);

    expect(computeSystemsPerPage(580, 195, 8)).toBe(2);
    expect(computeSystemsPerPage(120, 195, 8)).toBe(1); // minimum 1 system/page
    expect(computeSystemsPerPage(840, 150, 8)).toBe(5);

    const pages = computeStandPages(lines, 2);
    expect(pages).toEqual([
      {
        pageIndex: 0,
        startLineIndex: 0,
        endLineIndex: 2,
        startMeasureIndex: 0,
        endMeasureIndex: 8,
      },
      {
        pageIndex: 1,
        startLineIndex: 2,
        endLineIndex: 4,
        startMeasureIndex: 8,
        endMeasureIndex: 16,
      },
    ]);

    expect(findPageIndexForMeasure(pages, 0)).toBe(0);
    expect(findPageIndexForMeasure(pages, 7)).toBe(0);
    expect(findPageIndexForMeasure(pages, 8)).toBe(1);
    expect(findPageIndexForMeasure(pages, 15)).toBe(1);
    expect(findPageIndexForMeasure(pages, -2)).toBe(0);
    expect(findPageIndexForMeasure(pages, 99)).toBe(1);
    expect(computeStandPages([], 2)).toEqual([]);
  });

  it('interpolates playhead X monotonically across formatted anchors and clamps bounds', () => {
    const meta = {
      measureIndex: 0,
      lineIndex: 0,
      startStep: 0,
      endStep: 16,
      startX: 100,
      endX: 300,
      anchors: [
        { step: 8, x: 240 }, // intentionally non-uniform VexFlow spacing
      ],
    };

    expect(interpolateStandPlayheadX(meta, -4)).toBe(100);
    expect(interpolateStandPlayheadX(meta, 0)).toBe(100);
    expect(interpolateStandPlayheadX(meta, 4)).toBe(170);
    expect(interpolateStandPlayheadX(meta, 8)).toBe(240);
    expect(interpolateStandPlayheadX(meta, 12)).toBe(270);
    expect(interpolateStandPlayheadX(meta, 16)).toBe(300);
    expect(interpolateStandPlayheadX(meta, 24)).toBe(300);

    // Falls back to linear interpolation when no anchors are present
    const emptyMeasureMeta = { ...meta, anchors: [] };
    expect(interpolateStandPlayheadX(emptyMeasureMeta, 4)).toBe(150);
    expect(interpolateStandPlayheadX(emptyMeasureMeta, 8)).toBe(200);
    expect(interpolateStandPlayheadX(emptyMeasureMeta, 12)).toBe(250);
  });

  it('computes playback auto-scroll targets accurately for forward follow, end clamping, and loop rewind', () => {
    // At start of song / comfortably inside viewport -> no scroll
    expect(
      computePlaybackAutoScrollLeft({
        playheadPx: 0,
        currentScrollLeft: 0,
        visibleWidthPx: 1000,
        maxScrollLeftPx: 2500,
      })
    ).toBeNull();
    expect(
      computePlaybackAutoScrollLeft({
        playheadPx: 500,
        currentScrollLeft: 0,
        visibleWidthPx: 1000,
        maxScrollLeftPx: 2500,
      })
    ).toBeNull();

    // Crossing 82% threshold -> advances so playhead sits near 18% from left
    expect(
      computePlaybackAutoScrollLeft({
        playheadPx: 850,
        currentScrollLeft: 0,
        visibleWidthPx: 1000,
        maxScrollLeftPx: 2500,
      })
    ).toBe(670);

    // Near end of song -> clamps to maxScrollLeftPx
    expect(
      computePlaybackAutoScrollLeft({
        playheadPx: 3400,
        currentScrollLeft: 2000,
        visibleWidthPx: 1000,
        maxScrollLeftPx: 2500,
      })
    ).toBe(2500);

    // Loop / rewind back to start while scrolled right -> snaps back to 0
    expect(
      computePlaybackAutoScrollLeft({
        playheadPx: 0,
        currentScrollLeft: 1800,
        visibleWidthPx: 1000,
        maxScrollLeftPx: 2500,
      })
    ).toBe(0);

    // No scrollable overflow -> null
    expect(
      computePlaybackAutoScrollLeft({
        playheadPx: 900,
        currentScrollLeft: 0,
        visibleWidthPx: 1000,
        maxScrollLeftPx: 0,
      })
    ).toBeNull();
  });

  it('notates 16th notes, aligned trailing 16th rests, and dotted-8th + 16th rhythms accurately', () => {
    // Single 16th note at tick 0 -> 16th note + 16th rest + 8th rest + quarter rest + half rest
    const singleSixteenth = buildPartMeasureItems([makeNote('s1', 60, 0, 1)], 0, 16);
    expect(sumTicks(singleSixteenth)).toBe(16);
    expect(
      singleSixteenth.map((item) => [item.kind, item.durationTicks, item.vexDuration])
    ).toEqual([
      ['note', 1, '16'],
      ['rest', 1, '16'],
      ['rest', 2, '8'],
      ['rest', 4, 'q'],
      ['rest', 8, 'h'],
    ]);

    // Four consecutive 16th notes on Beat 1
    const fourSixteenths = buildPartMeasureItems(
      [
        makeNote('f1', 60, 0, 1),
        makeNote('f2', 62, 1, 1),
        makeNote('f3', 64, 2, 1),
        makeNote('f4', 65, 3, 1),
      ],
      0,
      16
    );
    expect(sumTicks(fourSixteenths)).toBe(16);
    expect(
      fourSixteenths.map((item) => [item.kind, item.durationTicks, item.vexDuration])
    ).toEqual([
      ['note', 1, '16'],
      ['note', 1, '16'],
      ['note', 1, '16'],
      ['note', 1, '16'],
      ['rest', 4, 'q'],
      ['rest', 8, 'h'],
    ]);

    // Dotted 8th (3 ticks) + 16th (1 tick)
    const dottedEighthSixteenth = buildPartMeasureItems(
      [makeNote('d1', 64, 0, 3), makeNote('d2', 67, 3, 1)],
      0,
      16
    );
    expect(sumTicks(dottedEighthSixteenth)).toBe(16);
    expect(
      dottedEighthSixteenth.map((item) => [
        item.kind,
        item.durationTicks,
        item.vexDuration,
        item.dots,
      ])
    ).toEqual([
      ['note', 3, '8', 1],
      ['note', 1, '16', 0],
      ['rest', 4, 'q', 0],
      ['rest', 8, 'h', 0],
    ]);
  });
});
