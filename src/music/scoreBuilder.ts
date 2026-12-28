import {
  getDefaultAccidentalForKey,
  getTicksPerMeasure,
  midiToVexKey,
} from './pitchUtils';
import type { KeySignatureId, NoteEvent, Song } from '../types/music';

export type VexDurationCode = 'w' | 'h' | 'q' | '8' | '16';

export interface ScoreItem {
  kind: 'note' | 'rest';
  /** Song-wide 16th-note step start. */
  startStep: number;
  /** Song-wide 16th-note step end. */
  endStep: number;
  /** Local step within the measure [0..ticksPerMeasure). */
  localStart: number;
  /** Exact duration in 16th-note ticks. */
  durationTicks: number;
  /** Base VexFlow duration symbol (without dot/rest suffix). */
  vexDuration: VexDurationCode;
  /** Number of augmentation dots (0 or 1). */
  dots: number;
  /** MIDI pitches (sorted ascending; empty for rests). */
  pitches: number[];
  /** Source NoteEvent IDs contributing to this ScoreItem. */
  sourceNoteIds: string[];
  /** Pitches tied in from the immediately preceding item/measure. */
  tiedFromPrevPitches: number[];
  /** Pitches tied out to the immediately following item/measure. */
  tiedToNextPitches: number[];
  /** Per-pitch display accidental ('#' | 'b' | 'n' | null), parallel to `pitches`. */
  displayAccidentals: Array<'#' | 'b' | 'n' | null>;
}

export interface ScoreMeasure {
  measureIndex: number;
  trebleItems: ScoreItem[];
  bassItems: ScoreItem[];
}

interface ClippedNote {
  note: NoteEvent;
  localStart: number;
  localEnd: number;
  startsBeforeMeasure: boolean;
  endsAfterMeasure: boolean;
}

interface DurationSpec {
  ticks: number;
  vexDuration: VexDurationCode;
  dots: number;
}

const NOTE_DURATION_SPECS: ReadonlyArray<DurationSpec> = [
  { ticks: 16, vexDuration: 'w', dots: 0 },
  { ticks: 12, vexDuration: 'h', dots: 1 },
  { ticks: 8, vexDuration: 'h', dots: 0 },
  { ticks: 6, vexDuration: 'q', dots: 1 },
  { ticks: 4, vexDuration: 'q', dots: 0 },
  { ticks: 3, vexDuration: '8', dots: 1 },
  { ticks: 2, vexDuration: '8', dots: 0 },
  { ticks: 1, vexDuration: '16', dots: 0 },
];

const REST_DURATION_SPECS: ReadonlyArray<DurationSpec> = [
  { ticks: 16, vexDuration: 'w', dots: 0 },
  { ticks: 8, vexDuration: 'h', dots: 0 },
  { ticks: 4, vexDuration: 'q', dots: 0 },
  { ticks: 2, vexDuration: '8', dots: 0 },
  { ticks: 1, vexDuration: '16', dots: 0 },
];

function getSpecForTicks(ticks: number, isRest: boolean): DurationSpec {
  const table = isRest ? REST_DURATION_SPECS : NOTE_DURATION_SPECS;
  for (const spec of table) {
    if (spec.ticks === ticks) {
      return spec;
    }
  }
  throw new Error(`Unsupported notation chunk tick length: ${ticks} (isRest=${isRest})`);
}

/**
 * Splits `[segStart, segEnd]` inside a measure into valid readable notation chunks `[start, end]`,
 * ensuring rests respect beat boundaries and notes respect the half-barline cleanly.
 */
export function splitSegmentIntoNotationChunks(
  segStart: number,
  segEnd: number,
  isRest: boolean,
  ticksPerMeasure: number
): Array<[number, number]> {
  if (segStart >= segEnd) return [];

  if (ticksPerMeasure === 16) {
    // Full measure whole note / whole rest
    if (segStart === 0 && segEnd === 16) {
      return [[0, 16]];
    }

    if (!isRest) {
      // Standard readable 4/4 shapes that cross tick 8 without needing a tie
      if (
        (segStart === 0 && segEnd === 12) ||
        (segStart === 4 && segEnd === 16) ||
        (segStart === 4 && segEnd === 12)
      ) {
        return [[segStart, segEnd]];
      }
    }

    // Split across half-bar boundary (beat 3 = tick 8)
    if (segStart < 8 && segEnd > 8) {
      return [
        ...splitSegmentIntoNotationChunks(segStart, 8, isRest, ticksPerMeasure),
        ...splitSegmentIntoNotationChunks(8, segEnd, isRest, ticksPerMeasure),
      ];
    }

    // For rests, keep off-beat rests split at beat boundaries (every 4 ticks)
    if (isRest && segStart % 4 !== 0) {
      const nextBeat = Math.floor(segStart / 4) * 4 + 4;
      if (segEnd > nextBeat) {
        return [
          ...splitSegmentIntoNotationChunks(segStart, nextBeat, true, ticksPerMeasure),
          ...splitSegmentIntoNotationChunks(nextBeat, segEnd, true, ticksPerMeasure),
        ];
      }
    }

    // For rests starting on beat 2 or 4 with length > 4 (e.g. [4, 8] is fine, [2, 8] handled above;
    // [4, 12] already split at 8 above).
    // For notes ending on half-bar/bar-end from off-beat 8th (e.g. [2, 8] or [10, 16]),
    // prefer 8th + quarter over dotted quarter starting on an off-beat.
    if (!isRest && segStart % 4 === 2 && segEnd - segStart === 6) {
      const nextBeat = segStart + 2;
      return [
        [segStart, nextBeat],
        [nextBeat, segEnd],
      ];
    }
  }

  // Greedy decomposition into valid notation durations
  const specs = isRest ? REST_DURATION_SPECS : NOTE_DURATION_SPECS;
  const chunks: Array<[number, number]> = [];
  let cursor = segStart;
  while (cursor < segEnd) {
    const remaining = segEnd - cursor;
    // In non-4/4 or general fallback, if a whole-measure rest in 3/4 (12 ticks) happens,
    // REST_DURATION_SPECS uses 8 + 4 so VexFlow voice ticks always match 3/4 cleanly.
    let matched = specs.find((s) => s.ticks <= remaining);
    if (!matched) {
      matched = { ticks: 1, vexDuration: '16', dots: 0 };
    }
    // Keep odd 16th-tick rests aligned to 8th-note subdivisions (e.g., [1..2] then [2..4] instead of [1..3] then [3..4])
    if (isRest && cursor % 2 === 1 && matched.ticks > 1) {
      matched = { ticks: 1, vexDuration: '16', dots: 0 };
    }
    // Avoid placing a half rest across beats 2-3 (tick 4..12) or starting at beat 2 in 4/4
    if (isRest && ticksPerMeasure === 16 && matched.ticks === 8 && cursor % 8 !== 0) {
      matched = { ticks: 4, vexDuration: 'q', dots: 0 };
    }
    chunks.push([cursor, cursor + matched.ticks]);
    cursor += matched.ticks;
  }
  return chunks;
}

export function buildPartMeasureItems(
  notes: NoteEvent[],
  measureIndex: number,
  ticksPerMeasure: number,
  keySignature: KeySignatureId = 'C'
): ScoreItem[] {
  const mStart = measureIndex * ticksPerMeasure;
  const mEnd = mStart + ticksPerMeasure;

  const clipped: ClippedNote[] = [];
  for (const n of notes) {
    const nStart = n.startStep;
    const nEnd = n.startStep + n.durationSteps;
    if (nStart < mEnd && nEnd > mStart) {
      clipped.push({
        note: n,
        localStart: Math.max(0, nStart - mStart),
        localEnd: Math.min(ticksPerMeasure, nEnd - mStart),
        startsBeforeMeasure: nStart < mStart,
        endsAfterMeasure: nEnd > mEnd,
      });
    }
  }

  if (clipped.length === 0) {
    const chunks = splitSegmentIntoNotationChunks(0, ticksPerMeasure, true, ticksPerMeasure);
    return chunks.map(([cStart, cEnd]) => {
      const durationTicks = cEnd - cStart;
      const spec = getSpecForTicks(durationTicks, true);
      return {
        kind: 'rest',
        startStep: mStart + cStart,
        endStep: mStart + cEnd,
        localStart: cStart,
        durationTicks,
        vexDuration: spec.vexDuration,
        dots: spec.dots,
        pitches: [],
        sourceNoteIds: [],
        tiedFromPrevPitches: [],
        tiedToNextPitches: [],
        displayAccidentals: [],
      };
    });
  }

  const boundarySet = new Set<number>([0, ticksPerMeasure]);
  for (const c of clipped) {
    boundarySet.add(c.localStart);
    boundarySet.add(c.localEnd);
  }
  const boundaries = Array.from(boundarySet).sort((a, b) => a - b);

  // Measure accidental state keyed by `${diatonic}/${octave}`
  const measureAccState = new Map<string, '#' | 'b' | 'n'>();
  const items: ScoreItem[] = [];

  for (let i = 0; i < boundaries.length - 1; i++) {
    const segStart = boundaries[i];
    const segEnd = boundaries[i + 1];
    if (segStart >= segEnd) continue;

    // Collect active clipped notes spanning [segStart, segEnd].
    // Because boundaries include every localStart and localEnd, any note overlapping
    // the segment covers the full segment [segStart, segEnd].
    const activeByPitch = new Map<number, ClippedNote>();
    for (const c of clipped) {
      if (c.localStart <= segStart && c.localEnd >= segEnd) {
        const existing = activeByPitch.get(c.note.pitch);
        // If duplicate notes overlap on the same pitch, keep the one extending furthest
        if (!existing || c.localEnd > existing.localEnd) {
          activeByPitch.set(c.note.pitch, c);
        }
      }
    }

    const isRest = activeByPitch.size === 0;
    const chunks = splitSegmentIntoNotationChunks(segStart, segEnd, isRest, ticksPerMeasure);
    const sortedPitches = Array.from(activeByPitch.keys()).sort((a, b) => a - b);

    for (const [cStart, cEnd] of chunks) {
      const durationTicks = cEnd - cStart;
      const spec = getSpecForTicks(durationTicks, isRest);

      if (isRest) {
        items.push({
          kind: 'rest',
          startStep: mStart + cStart,
          endStep: mStart + cEnd,
          localStart: cStart,
          durationTicks,
          vexDuration: spec.vexDuration,
          dots: spec.dots,
          pitches: [],
          sourceNoteIds: [],
          tiedFromPrevPitches: [],
          tiedToNextPitches: [],
          displayAccidentals: [],
        });
        continue;
      }

      const sourceNoteIds: string[] = [];
      const tiedFromPrevPitches: number[] = [];
      const tiedToNextPitches: number[] = [];
      const displayAccidentals: Array<'#' | 'b' | 'n' | null> = [];

      for (const pitch of sortedPitches) {
        const active = activeByPitch.get(pitch)!;
        sourceNoteIds.push(active.note.id);

        const isFromPrev =
          active.localStart < cStart || (active.startsBeforeMeasure && cStart === 0);
        const isToNext =
          active.localEnd > cEnd || (active.endsAfterMeasure && cEnd === ticksPerMeasure);

        if (isFromPrev) tiedFromPrevPitches.push(pitch);
        if (isToNext) tiedToNextPitches.push(pitch);

        // Only compute/display an accidental at the attack of the note (not on tied continuations)
        if (isFromPrev) {
          displayAccidentals.push(null);
        } else {
          const vexInfo = midiToVexKey(pitch, active.note.accidental, keySignature);
          const desiredAcc: '#' | 'b' | 'n' = vexInfo.accidental ?? 'n';
          const stateKey = `${vexInfo.diatonic}/${vexInfo.octave}`;
          const currentAcc =
            measureAccState.get(stateKey) ??
            getDefaultAccidentalForKey(vexInfo.diatonic, keySignature);

          if (desiredAcc !== currentAcc) {
            displayAccidentals.push(desiredAcc);
            measureAccState.set(stateKey, desiredAcc);
          } else {
            displayAccidentals.push(null);
          }
        }
      }

      items.push({
        kind: 'note',
        startStep: mStart + cStart,
        endStep: mStart + cEnd,
        localStart: cStart,
        durationTicks,
        vexDuration: spec.vexDuration,
        dots: spec.dots,
        pitches: sortedPitches,
        sourceNoteIds,
        tiedFromPrevPitches,
        tiedToNextPitches,
        displayAccidentals,
      });
    }
  }

  return items;
}

export type StandMeasuresPerLine = 'auto' | 2 | 3 | 4;

export const STAND_FIXED_MEASURES_PER_LINE = 4;

export type StandViewMode = 'scroll' | 'page';

export interface ScoreLineSpec {
  startIdx: number;
  endIdx: number;
  widths: number[];
}

export interface StandPageSpec {
  pageIndex: number;
  startLineIndex: number;
  endLineIndex: number;
  startMeasureIndex: number;
  endMeasureIndex: number;
}

export interface StandPlayheadAnchor {
  step: number;
  x: number;
}

export interface StandMeasurePlayheadMeta {
  measureIndex: number;
  lineIndex: number;
  startStep: number;
  endStep: number;
  startX: number;
  endX: number;
  anchors: StandPlayheadAnchor[];
}

/**
 * Computes how many 4-measure systems fit cleanly inside one page viewport.
 */
export function computeSystemsPerPage(
  availableHeightPx: number,
  renderedSystemHeightPx: number,
  systemGapPx = 8
): number {
  const safeAvailable = Math.max(0, availableHeightPx);
  const safeStep = Math.max(80, renderedSystemHeightPx + systemGapPx);
  return Math.max(1, Math.floor((safeAvailable + systemGapPx) / safeStep));
}

/**
 * Groups system lines into consecutive fixed-capacity pages for Page-Turn Mode.
 */
export function computeStandPages(
  lines: ScoreLineSpec[],
  systemsPerPage: number
): StandPageSpec[] {
  if (lines.length === 0) return [];
  const perPage = Math.max(1, Math.floor(systemsPerPage));
  const pages: StandPageSpec[] = [];

  for (let startLine = 0; startLine < lines.length; startLine += perPage) {
    const endLine = Math.min(lines.length, startLine + perPage);
    pages.push({
      pageIndex: pages.length,
      startLineIndex: startLine,
      endLineIndex: endLine,
      startMeasureIndex: lines[startLine].startIdx,
      endMeasureIndex: lines[endLine - 1].endIdx,
    });
  }

  return pages;
}

/**
 * Returns the 0-based page index containing `measureIndex`, safely clamped.
 */
export function findPageIndexForMeasure(
  pages: StandPageSpec[],
  measureIndex: number
): number {
  if (pages.length === 0) return 0;
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    if (
      measureIndex >= page.startMeasureIndex &&
      measureIndex < page.endMeasureIndex
    ) {
      return page.pageIndex;
    }
  }
  if (measureIndex < pages[0].startMeasureIndex) return 0;
  return pages[pages.length - 1].pageIndex;
}

/**
 * Interpolates a smooth horizontal playhead X position inside a single measure
 * using monotonic piecewise-linear interpolation over formatted VexFlow note anchors.
 */
export function interpolateStandPlayheadX(
  measure: StandMeasurePlayheadMeta,
  step: number
): number {
  const { startStep, endStep, startX, endX } = measure;
  const spanStep = Math.max(1e-6, endStep - startStep);
  const clampedStep = Math.max(startStep, Math.min(endStep, step));

  if (endX <= startX) return startX;

  // Build monotonic control points bounded strictly by [startStep..endStep] and [startX..endX]
  const points: StandPlayheadAnchor[] = [{ step: startStep, x: startX }];
  const sortedAnchors = [...measure.anchors]
    .filter(
      (a) =>
        Number.isFinite(a.step) &&
        Number.isFinite(a.x) &&
        a.step > startStep &&
        a.step < endStep
    )
    .sort((a, b) => a.step - b.step);

  for (const anchor of sortedAnchors) {
    const clampedX = Math.max(startX, Math.min(endX, anchor.x));
    const prev = points[points.length - 1];
    if (anchor.step === prev.step) {
      prev.x = Math.max(prev.x, clampedX);
      continue;
    }
    const monoX = Math.max(prev.x, clampedX);
    points.push({ step: anchor.step, x: monoX });
  }

  points.push({ step: endStep, x: endX });

  if (points.length <= 2) {
    return startX + ((clampedStep - startStep) / spanStep) * (endX - startX);
  }

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (clampedStep <= b.step) {
      const segSpan = Math.max(1e-6, b.step - a.step);
      const t = Math.max(0, Math.min(1, (clampedStep - a.step) / segSpan));
      return a.x + t * (b.x - a.x);
    }
  }

  return endX;
}

/**
 * Computes the next horizontal `scrollLeft` needed to keep a playback cursor
 * comfortably inside the visible viewport, or `null` when no scroll is needed.
 */
export function computePlaybackAutoScrollLeft(params: {
  playheadPx: number;
  currentScrollLeft: number;
  visibleWidthPx: number;
  maxScrollLeftPx: number;
}): number | null {
  const { playheadPx, currentScrollLeft, visibleWidthPx, maxScrollLeftPx } = params;
  if (visibleWidthPx <= 0 || maxScrollLeftPx <= 0) return null;

  const leftGuard = currentScrollLeft <= 1 ? 0 : Math.min(24, visibleWidthPx * 0.1);
  const rightThreshold = currentScrollLeft + visibleWidthPx * 0.82;

  if (playheadPx >= currentScrollLeft + leftGuard && playheadPx <= rightThreshold) {
    return null;
  }

  const target = Math.max(
    0,
    Math.min(maxScrollLeftPx, playheadPx - visibleWidthPx * 0.18)
  );
  if (Math.abs(target - currentScrollLeft) < 1) return null;
  return target;
}

/**
 * Computes evenly justified system line breaks and per-measure widths for Music Stand Mode.
 */
export function computeStandScoreLines(
  totalMeasures: number,
  usableWidth: number,
  keyAccidentalCount: number | boolean,
  override: StandMeasuresPerLine = 'auto'
): ScoreLineSpec[] {
  if (totalMeasures <= 0) return [];

  const accCount =
    typeof keyAccidentalCount === 'boolean'
      ? keyAccidentalCount
        ? 2
        : 0
      : Math.max(0, keyAccidentalCount);
  const safeUsableWidth = Math.max(320, Math.floor(usableWidth));
  const autoCount =
    safeUsableWidth >= 820
      ? 4
      : safeUsableWidth >= 690
        ? 3
        : safeUsableWidth >= 420
          ? 2
          : 1;
  const targetPerLine =
    override === 'auto'
      ? Math.min(totalMeasures, autoCount)
      : Math.max(1, Math.min(totalMeasures, override));

  const lines: ScoreLineSpec[] = [];
  for (let start = 0; start < totalMeasures; start += targetPerLine) {
    const end = Math.min(totalMeasures, start + targetPerLine);
    const count = end - start;
    const extraClefWidth = count > 1 ? 42 + accCount * 12 : 0;
    const distributable = Math.max(count * 80, safeUsableWidth - extraClefWidth);
    const baseWidth = Math.floor(distributable / count);
    const usedSoFar = baseWidth * count + extraClefWidth;
    const remainder = safeUsableWidth - usedSoFar;

    const widths = Array.from({ length: count }, (_, idx) => {
      let w = baseWidth + (idx === 0 ? extraClefWidth : 0);
      if (idx === count - 1 && remainder > 0) {
        w += remainder;
      }
      return w;
    });

    lines.push({ startIdx: start, endIdx: end, widths });
  }

  return lines;
}

export function buildGrandStaffScore(song: Song): ScoreMeasure[] {
  const ticksPerMeasure = getTicksPerMeasure(song.timeSignature);
  const measures: ScoreMeasure[] = [];

  for (let m = 0; m < song.measureCount; m++) {
    measures.push({
      measureIndex: m,
      trebleItems: buildPartMeasureItems(
        song.tracks.melody,
        m,
        ticksPerMeasure,
        song.keySignature
      ),
      bassItems: buildPartMeasureItems(
        song.tracks.leftHand,
        m,
        ticksPerMeasure,
        song.keySignature
      ),
    });
  }

  return measures;
}
