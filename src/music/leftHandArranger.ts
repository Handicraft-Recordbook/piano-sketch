import {
  KEY_SIGNATURE_OPTIONS,
  generateNoteId,
  getTicksPerMeasure,
  getTotalTicks,
} from './pitchUtils';
import type {
  ArrangementMeta,
  KeySignatureId,
  LeftHandDifficulty,
  NoteEvent,
  Song,
} from '../types/music';

export interface ChordSlot {
  measureIndex: number;
  slotIndexInMeasure: number;
  startStep: number;
  durationSteps: number;
  chordName: string;
  rootPc: number;
  tonePcs: number[];
}

export interface ArrangeLeftHandOptions {
  difficulty: LeftHandDifficulty;
  variationIndex?: number;
  lockedMeasures?: ReadonlyArray<number>;
}

export interface ArrangeLeftHandResult {
  notes: NoteEvent[];
  chordsByMeasure: string[];
  chordSlots: ChordSlot[];
  style: ArrangementMeta['style'];
}

export type ChordSlotScope = 'full' | 'first' | 'second';

export type ChordCandidateTier = 'selected' | 'recommended' | 'other';

export interface ChordCandidateInfo {
  chordName: string;
  rootPc: number;
  tonePcs: number[];
  diatonic: boolean;
  score: number;
  tier: ChordCandidateTier;
}

export interface RevoiceChordSlotOptions {
  measureIndex: number;
  scope: ChordSlotScope;
  chordName: string;
  difficulty?: LeftHandDifficulty;
  variationIndex?: number;
}

export interface RevoiceChordSlotResult {
  notes: NoteEvent[];
  chordsByMeasure: string[];
  nextScope: ChordSlotScope;
  previewPitches: number[];
}

interface ChordDef {
  name: string;
  rootPc: number;
  tonePcs: number[]; // [root, 3rd, 5th, (optional 7th)]
  diatonic: boolean;
  degree: 'I' | 'ii' | 'iii' | 'IV' | 'V' | 'V7' | 'vi' | 'i' | 'III' | 'iv' | 'v' | 'VI' | 'VII' | 'sec';
}

interface KeyCandidate {
  id: KeySignatureId;
  mode: 'major' | 'minor';
  tonicPc: number;
  scalePcs: Set<number>;
  harmonicLeadPc?: number;
  triadPcs: Set<number>;
  prefersFlats: boolean;
  accidentalCount: number;
  priorityBias: number;
}

const NOTE_NAMES_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
const NOTE_NAMES_FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;
const NOTE_NAMES_MIXED = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'] as const;

const PRIORITY_BIAS_BY_KEY: Partial<Record<KeySignatureId, number>> = {
  C: 0.45,
  Am: 0.25,
  G: 0.1,
  F: 0.1,
  Em: 0.05,
  Dm: 0.05,
};

const KEY_CANDIDATES: ReadonlyArray<KeyCandidate> = KEY_SIGNATURE_OPTIONS.map((opt) => {
  const t = opt.tonicPc;
  if (opt.mode === 'major') {
    return {
      id: opt.id,
      mode: 'major',
      tonicPc: t,
      scalePcs: new Set([0, 2, 4, 5, 7, 9, 11].map((off) => (t + off) % 12)),
      triadPcs: new Set([0, 4, 7].map((off) => (t + off) % 12)),
      prefersFlats: opt.prefersFlats,
      accidentalCount: Object.keys(opt.accidentals).length,
      priorityBias: PRIORITY_BIAS_BY_KEY[opt.id] ?? 0,
    };
  }
  return {
    id: opt.id,
    mode: 'minor',
    tonicPc: t,
    scalePcs: new Set([0, 2, 3, 5, 7, 8, 10].map((off) => (t + off) % 12)),
    harmonicLeadPc: (t + 11) % 12,
    triadPcs: new Set([0, 3, 7].map((off) => (t + off) % 12)),
    prefersFlats: opt.prefersFlats,
    accidentalCount: Object.keys(opt.accidentals).length,
    priorityBias: PRIORITY_BIAS_BY_KEY[opt.id] ?? 0,
  };
});

const LEFT_HAND_MIN_PITCH = 36; // C2 (hard floor when melody itself is very low)
const LEFT_HAND_PREFERRED_MIN_PITCH = 43; // G2 (bottom line of bass clef)
const LEFT_HAND_MAX_PITCH = 62; // D4 (1 ledger line above bass clef)

interface RawSlot {
  measureIndex: number;
  slotIndexInMeasure: number;
  startStep: number;
  durationSteps: number;
}

function getPitchClass(midi: number): number {
  return ((midi % 12) + 12) % 12;
}

function isSemitoneClash(pcA: number, pcB: number): boolean {
  const diff = (pcA - pcB + 12) % 12;
  return diff === 1 || diff === 11;
}

function isTritone(pcA: number, pcB: number): boolean {
  return (pcA - pcB + 12) % 12 === 6;
}

function getBeatWeight(localTick: number): number {
  const mod16 = ((localTick % 16) + 16) % 16;
  if (mod16 === 0) return 1.8;
  if (mod16 === 8) return 1.4;
  if (mod16 === 4 || mod16 === 12) return 1.1;
  return 0.7;
}

function detectKeyFromMelody(melody: NoteEvent[]): KeyCandidate {
  if (melody.length === 0) return KEY_CANDIDATES[0];

  const sorted = [...melody].sort((a, b) => a.startStep - b.startStep);
  const firstNotePc = getPitchClass(sorted[0].pitch);
  const lastNotePc = getPitchClass(sorted[sorted.length - 1].pitch);

  let bestKey = KEY_CANDIDATES[0];
  let bestScore = -Infinity;

  for (const key of KEY_CANDIDATES) {
    let score = key.priorityBias;
    for (const n of sorted) {
      const pc = getPitchClass(n.pitch);
      const dur = Math.min(16, n.durationSteps) * 0.25;
      if (key.scalePcs.has(pc)) {
        score += 2.0 * dur;
        if (key.triadPcs.has(pc)) {
          score += 0.9 * dur;
        }
      } else if (key.harmonicLeadPc !== undefined && pc === key.harmonicLeadPc) {
        score += 1.2 * dur;
      } else {
        score -= 3.2 * dur;
      }
    }

    if (firstNotePc === key.tonicPc) score += 1.8;
    else if (key.triadPcs.has(firstNotePc)) score += 1.0;

    if (lastNotePc === key.tonicPc) score += 4.0;
    else if (key.triadPcs.has(lastNotePc)) score += 2.2;

    if (score > bestScore) {
      bestScore = score;
      bestKey = key;
    }
  }

  return bestKey;
}

function formatChordName(
  rootPc: number,
  quality: 'maj' | 'min' | 'dom7',
  key: KeyCandidate
): string {
  const table = key.prefersFlats
    ? NOTE_NAMES_FLAT
    : key.accidentalCount >= 2
      ? NOTE_NAMES_SHARP
      : NOTE_NAMES_MIXED;
  const rootName = table[rootPc];
  if (quality === 'min') return `${rootName}m`;
  if (quality === 'dom7') return `${rootName}7`;
  return rootName;
}

function buildMajorTriad(rootPc: number): number[] {
  return [rootPc, (rootPc + 4) % 12, (rootPc + 7) % 12];
}

function buildMinorTriad(rootPc: number): number[] {
  return [rootPc, (rootPc + 3) % 12, (rootPc + 7) % 12];
}

function buildDom7(rootPc: number): number[] {
  return [rootPc, (rootPc + 4) % 12, (rootPc + 7) % 12, (rootPc + 10) % 12];
}

function buildPaletteForKey(key: KeyCandidate): ChordDef[] {
  const t = key.tonicPc;
  if (key.mode === 'major') {
    const I = t;
    const ii = (t + 2) % 12;
    const iii = (t + 4) % 12;
    const IV = (t + 5) % 12;
    const V = (t + 7) % 12;
    const vi = (t + 9) % 12;
    const bVII = (t + 10) % 12;

    return [
      { name: formatChordName(I, 'maj', key), rootPc: I, tonePcs: buildMajorTriad(I), diatonic: true, degree: 'I' },
      { name: formatChordName(ii, 'min', key), rootPc: ii, tonePcs: buildMinorTriad(ii), diatonic: true, degree: 'ii' },
      { name: formatChordName(iii, 'min', key), rootPc: iii, tonePcs: buildMinorTriad(iii), diatonic: true, degree: 'iii' },
      { name: formatChordName(IV, 'maj', key), rootPc: IV, tonePcs: buildMajorTriad(IV), diatonic: true, degree: 'IV' },
      { name: formatChordName(V, 'maj', key), rootPc: V, tonePcs: buildMajorTriad(V), diatonic: true, degree: 'V' },
      { name: formatChordName(V, 'dom7', key), rootPc: V, tonePcs: buildDom7(V), diatonic: true, degree: 'V7' },
      { name: formatChordName(vi, 'min', key), rootPc: vi, tonePcs: buildMinorTriad(vi), diatonic: true, degree: 'vi' },
      // Secondary / borrowed chords for accidental melody notes
      { name: formatChordName(ii, 'maj', key), rootPc: ii, tonePcs: buildMajorTriad(ii), diatonic: false, degree: 'sec' },
      { name: formatChordName(iii, 'maj', key), rootPc: iii, tonePcs: buildMajorTriad(iii), diatonic: false, degree: 'sec' },
      { name: formatChordName(vi, 'maj', key), rootPc: vi, tonePcs: buildMajorTriad(vi), diatonic: false, degree: 'sec' },
      { name: formatChordName(IV, 'min', key), rootPc: IV, tonePcs: buildMinorTriad(IV), diatonic: false, degree: 'sec' },
      { name: formatChordName(bVII, 'maj', key), rootPc: bVII, tonePcs: buildMajorTriad(bVII), diatonic: false, degree: 'sec' },
    ];
  }

  // Minor key palette
  const i = t;
  const III = (t + 3) % 12;
  const iv = (t + 5) % 12;
  const v = (t + 7) % 12;
  const VI = (t + 8) % 12;
  const VII = (t + 10) % 12;
  const II = (t + 2) % 12;

  return [
    { name: formatChordName(i, 'min', key), rootPc: i, tonePcs: buildMinorTriad(i), diatonic: true, degree: 'i' },
    { name: formatChordName(III, 'maj', key), rootPc: III, tonePcs: buildMajorTriad(III), diatonic: true, degree: 'III' },
    { name: formatChordName(iv, 'min', key), rootPc: iv, tonePcs: buildMinorTriad(iv), diatonic: true, degree: 'iv' },
    { name: formatChordName(v, 'min', key), rootPc: v, tonePcs: buildMinorTriad(v), diatonic: true, degree: 'v' },
    { name: formatChordName(v, 'maj', key), rootPc: v, tonePcs: buildMajorTriad(v), diatonic: true, degree: 'V' },
    { name: formatChordName(v, 'dom7', key), rootPc: v, tonePcs: buildDom7(v), diatonic: true, degree: 'V7' },
    { name: formatChordName(VI, 'maj', key), rootPc: VI, tonePcs: buildMajorTriad(VI), diatonic: true, degree: 'VI' },
    { name: formatChordName(VII, 'maj', key), rootPc: VII, tonePcs: buildMajorTriad(VII), diatonic: true, degree: 'VII' },
    { name: formatChordName(II, 'maj', key), rootPc: II, tonePcs: buildMajorTriad(II), diatonic: false, degree: 'sec' },
    { name: formatChordName(iv, 'maj', key), rootPc: iv, tonePcs: buildMajorTriad(iv), diatonic: false, degree: 'sec' },
  ];
}

function scoreChordEmission(
  chord: ChordDef,
  key: KeyCandidate,
  melodyNotes: NoteEvent[],
  slotStart: number,
  slotEnd: number,
  isFirstSlot: boolean,
  isLastSlot: boolean,
  variation: number
): { score: number; hasMelody: boolean } {
  const overlapping: Array<{ note: NoteEvent; overlap: number }> = [];
  const slotNonDiatonicPcs = new Set<number>();

  for (const n of melodyNotes) {
    const nEnd = n.startStep + n.durationSteps;
    const overlapStart = Math.max(slotStart, n.startStep);
    const overlapEnd = Math.min(slotEnd, nEnd);
    if (overlapEnd > overlapStart) {
      overlapping.push({ note: n, overlap: overlapEnd - overlapStart });
      const pc = getPitchClass(n.pitch);
      if (!key.scalePcs.has(pc)) {
        slotNonDiatonicPcs.add(pc);
      }
    }
  }

  if (overlapping.length === 0) {
    // Silent half-bar inside an active measure: neutral emission so transition keeps previous chord
    return { score: chord.diatonic ? 0 : -5.0, hasMelody: false };
  }

  let score = chord.diatonic ? 0 : -3.4;

  // Reward a secondary/chromatic chord ONLY when it actually explains an accidental in THIS slot
  if (!chord.diatonic && slotNonDiatonicPcs.size > 0) {
    let matchesAccidental = false;
    for (const pc of slotNonDiatonicPcs) {
      if (chord.tonePcs.includes(pc)) {
        matchesAccidental = true;
        break;
      }
    }
    if (matchesAccidental) {
      score += 3.8;
    }
  }

  const root = chord.tonePcs[0];
  const third = chord.tonePcs[1];
  const fifth = chord.tonePcs[2];
  const seventh = chord.tonePcs[3];

  // Slight bias against unmotivated V7 unless melody contains the 7th or variation favors it
  if (chord.degree === 'V7') {
    score -= 0.55;
  }

  // Identify on-beat anchor notes (sounding right at slotStart, or earliest note in slot)
  const atStart = overlapping.filter(
    (o) => o.note.startStep <= slotStart && o.note.startStep + o.note.durationSteps > slotStart
  );
  const anchorList =
    atStart.length > 0
      ? atStart
      : [
          overlapping.reduce((earliest, curr) =>
            curr.note.startStep < earliest.note.startStep ? curr : earliest
          ),
        ];

  for (const { note } of anchorList) {
    const pc = getPitchClass(note.pitch);
    if (pc === root || pc === third) {
      score += 5.0;
    } else if (pc === fifth) {
      score += 4.2;
    } else if (seventh !== undefined && pc === seventh) {
      score += 2.4;
    } else if (
      isSemitoneClash(pc, root) ||
      isSemitoneClash(pc, third) ||
      isSemitoneClash(pc, fifth) ||
      isTritone(pc, root)
    ) {
      score -= 7.0;
    } else {
      score -= 3.5;
    }
  }

  // Score all overlapping melody tones weighted by beat strength & duration
  for (const { note, overlap } of overlapping) {
    const pc = getPitchClass(note.pitch);
    const w = getBeatWeight(note.startStep) * Math.min(8, overlap) * 0.25;

    if (pc === root || pc === third) {
      score += 3.2 * w;
    } else if (pc === fifth) {
      score += 2.5 * w;
    } else if (seventh !== undefined && pc === seventh) {
      score += 1.6 * w;
    } else if (
      isSemitoneClash(pc, root) ||
      isSemitoneClash(pc, third) ||
      isSemitoneClash(pc, fifth) ||
      isTritone(pc, root)
    ) {
      score -= 4.5 * w;
    } else {
      score -= 0.5 * w;
    }
  }

  // Variation style biases (gentle enough never to override consonance)
  if (variation === 0) {
    if (['I', 'IV', 'V', 'i', 'iv', 'v', 'V'].includes(chord.degree)) {
      score += 0.5;
    }
  } else if (variation === 1) {
    if (['ii', 'iii', 'vi', 'III', 'VI', 'iv'].includes(chord.degree)) {
      score += 0.85;
    }
  } else if (variation === 2) {
    if (['V7', 'IV', 'vi', 'VI', 'VII'].includes(chord.degree)) {
      score += 0.65;
    }
  }

  // Gentle tonic anchor at opening / closing ONLY if anchor note belongs to tonic triad
  const tonicDegree = key.mode === 'major' ? 'I' : 'i';
  if (chord.degree === tonicDegree) {
    const anchorMatchesTonic = anchorList.some(({ note }) =>
      chord.tonePcs.includes(getPitchClass(note.pitch))
    );
    if (isFirstSlot && anchorMatchesTonic) {
      score += 1.2;
    }
    if (isLastSlot && anchorMatchesTonic) {
      score += 2.6;
    }
  }

  return { score, hasMelody: true };
}

function scoreChordTransition(
  prev: ChordDef,
  next: ChordDef,
  sameMeasure: boolean,
  nextHasMelody: boolean
): number {
  if (!nextHasMelody) {
    return prev.name === next.name ? 6.0 : -3.0;
  }

  if (sameMeasure) {
    if (prev.name === next.name) return 2.2;
    if (prev.rootPc === next.rootPc) return 0.9;
    if ((prev.degree === 'V' || prev.degree === 'V7') && (next.degree === 'I' || next.degree === 'i')) {
      return 1.6;
    }
    if ((prev.degree === 'IV' || prev.degree === 'iv') && (next.degree === 'V' || next.degree === 'V7')) {
      return 1.3;
    }
    return -0.25;
  }

  if (prev.name === next.name) return -0.35;
  if ((prev.degree === 'V' || prev.degree === 'V7') && (next.degree === 'I' || next.degree === 'i')) {
    return 2.6;
  }
  if ((prev.degree === 'IV' || prev.degree === 'iv') && (next.degree === 'V' || next.degree === 'V7')) {
    return 2.1;
  }
  if ((prev.degree === 'ii') && (next.degree === 'V' || next.degree === 'V7')) {
    return 2.1;
  }
  if ((prev.degree === 'IV' || prev.degree === 'iv') && (next.degree === 'I' || next.degree === 'i')) {
    return 1.6;
  }
  if (prev.degree === 'vi' && ['IV', 'ii', 'V'].includes(next.degree)) {
    return 1.5;
  }
  if ((prev.degree === 'I' || prev.degree === 'i') && ['IV', 'V', 'vi', 'iv', 'VI', 'III', 'VII'].includes(next.degree)) {
    return 1.1;
  }
  if ((prev.degree === 'V' || prev.degree === 'V7') && next.degree === 'IV') {
    return -1.0;
  }
  return 0.1;
}

function resolveKeyAndPalette(song: Song): {
  key: KeyCandidate;
  palette: ChordDef[];
} {
  const melody = song.tracks.melody;
  const explicitKey =
    song.keySignature !== 'C'
      ? KEY_CANDIDATES.find((k) => k.id === song.keySignature)
      : undefined;
  const key = explicitKey ?? detectKeyFromMelody(melody);
  return { key, palette: buildPaletteForKey(key) };
}

function getSlotAnchors(
  melodyNotes: NoteEvent[],
  slotStart: number,
  slotEnd: number
): NoteEvent[] {
  const overlapping: NoteEvent[] = [];
  for (const n of melodyNotes) {
    if (n.startStep < slotEnd && n.startStep + n.durationSteps > slotStart) {
      overlapping.push(n);
    }
  }
  if (overlapping.length === 0) return [];
  const atStart = overlapping.filter(
    (n) => n.startStep <= slotStart && n.startStep + n.durationSteps > slotStart
  );
  if (atStart.length > 0) return atStart;
  return [
    overlapping.reduce((earliest, curr) =>
      curr.startStep < earliest.startStep ? curr : earliest
    ),
  ];
}

function hasSevereAnchorClash(
  chord: ChordDef,
  melodyNotes: NoteEvent[],
  slotStart: number,
  slotEnd: number
): boolean {
  const anchors = getSlotAnchors(melodyNotes, slotStart, slotEnd);
  const root = chord.tonePcs[0];
  const third = chord.tonePcs[1];
  const fifth = chord.tonePcs[2];
  const seventh = chord.tonePcs[3];

  for (const note of anchors) {
    const pc = getPitchClass(note.pitch);
    if (
      pc === root ||
      pc === third ||
      pc === fifth ||
      (seventh !== undefined && pc === seventh)
    ) {
      continue;
    }
    if (
      isSemitoneClash(pc, root) ||
      isSemitoneClash(pc, third) ||
      isSemitoneClash(pc, fifth) ||
      isTritone(pc, root)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Estimates chord progression slots over all measures that contain melody notes
 * (plus any locked measures that carry pinned chords so DP transitions bridge cleanly).
 */
export function estimateChordSlots(
  song: Song,
  variationIndex = 0,
  lockedMeasures?: ReadonlyArray<number>
): ChordSlot[] {
  const melody = song.tracks.melody;
  if (melody.length === 0) return [];

  const { key: detectedKey, palette } = resolveKeyAndPalette(song);

  const ticksPerMeasure = getTicksPerMeasure(song.timeSignature);
  const totalTicks = getTotalTicks(song);
  const variation = ((variationIndex % 3) + 3) % 3;

  const lockedSet = new Set(
    (lockedMeasures ?? []).filter((m) => m >= 0 && m < song.measureCount)
  );
  const workingPalette: ChordDef[] = [...palette];
  const pinnedSlotChordIdx = new Map<string, number>();

  const ensureInPalette = (name: string): number | undefined => {
    const existing = workingPalette.findIndex((c) => c.name === name);
    if (existing !== -1) return existing;
    const found = findChordDefAcrossKeys(name, workingPalette);
    if (!found) return undefined;
    workingPalette.push(found);
    return workingPalette.length - 1;
  };

  for (const m of lockedSet) {
    const raw = song.arrangementMeta?.chordsByMeasure?.[m]?.trim() ?? '';
    if (!raw) continue;
    const parts = raw
      .split(' / ')
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length === 0) continue;

    if (ticksPerMeasure === 16) {
      const firstIdx = ensureInPalette(parts[0]);
      const secondIdx =
        parts.length >= 2 ? ensureInPalette(parts[1]) : firstIdx;
      if (firstIdx !== undefined) pinnedSlotChordIdx.set(`${m}:0`, firstIdx);
      if (secondIdx !== undefined) pinnedSlotChordIdx.set(`${m}:1`, secondIdx);
    } else {
      const idx = ensureInPalette(parts[0]);
      if (idx !== undefined) pinnedSlotChordIdx.set(`${m}:0`, idx);
    }
  }

  const activeMeasures = new Set<number>();
  for (const n of melody) {
    const startM = Math.max(0, Math.floor(n.startStep / ticksPerMeasure));
    const endTick = Math.min(totalTicks, n.startStep + n.durationSteps);
    const endM = Math.min(
      song.measureCount - 1,
      Math.floor(Math.max(0, endTick - 1) / ticksPerMeasure)
    );
    for (let m = startM; m <= endM; m++) {
      activeMeasures.add(m);
    }
  }
  for (const m of lockedSet) {
    if (pinnedSlotChordIdx.has(`${m}:0`)) {
      activeMeasures.add(m);
    }
  }

  const rawSlots: RawSlot[] = [];
  for (let m = 0; m < song.measureCount; m++) {
    if (!activeMeasures.has(m)) continue;
    const mStart = m * ticksPerMeasure;
    if (ticksPerMeasure === 16) {
      rawSlots.push({
        measureIndex: m,
        slotIndexInMeasure: 0,
        startStep: mStart,
        durationSteps: 8,
      });
      rawSlots.push({
        measureIndex: m,
        slotIndexInMeasure: 1,
        startStep: mStart + 8,
        durationSteps: 8,
      });
    } else {
      rawSlots.push({
        measureIndex: m,
        slotIndexInMeasure: 0,
        startStep: mStart,
        durationSteps: ticksPerMeasure,
      });
    }
  }

  if (rawSlots.length === 0) return [];

  const numChords = workingPalette.length;
  const dp: number[][] = Array.from({ length: rawSlots.length }, () =>
    new Array<number>(numChords).fill(-Infinity)
  );
  const back: number[][] = Array.from({ length: rawSlots.length }, () =>
    new Array<number>(numChords).fill(0)
  );

  const firstSlot = rawSlots[0];
  const firstPinned = pinnedSlotChordIdx.get(
    `${firstSlot.measureIndex}:${firstSlot.slotIndexInMeasure}`
  );
  for (let c = 0; c < numChords; c++) {
    if (firstPinned !== undefined && c !== firstPinned) continue;
    dp[0][c] = scoreChordEmission(
      workingPalette[c],
      detectedKey,
      melody,
      firstSlot.startStep,
      firstSlot.startStep + firstSlot.durationSteps,
      true,
      rawSlots.length === 1,
      variation
    ).score;
  }

  for (let t = 1; t < rawSlots.length; t++) {
    const s = rawSlots[t];
    const prevSlot = rawSlots[t - 1];
    const sameMeasure = s.measureIndex === prevSlot.measureIndex;
    const isLast = t === rawSlots.length - 1;
    const pinnedIdx = pinnedSlotChordIdx.get(
      `${s.measureIndex}:${s.slotIndexInMeasure}`
    );

    for (let c = 0; c < numChords; c++) {
      if (pinnedIdx !== undefined && c !== pinnedIdx) continue;
      const emission = scoreChordEmission(
        workingPalette[c],
        detectedKey,
        melody,
        s.startStep,
        s.startStep + s.durationSteps,
        false,
        isLast,
        variation
      );

      let bestScore = -Infinity;
      let bestPrev = 0;
      for (let p = 0; p < numChords; p++) {
        if (dp[t - 1][p] === -Infinity) continue;
        const candidate =
          dp[t - 1][p] +
          scoreChordTransition(
            workingPalette[p],
            workingPalette[c],
            sameMeasure,
            emission.hasMelody
          ) +
          emission.score;
        if (candidate > bestScore) {
          bestScore = candidate;
          bestPrev = p;
        }
      }
      dp[t][c] = bestScore;
      back[t][c] = bestPrev;
    }
  }

  let bestLast = 0;
  for (let c = 1; c < numChords; c++) {
    if (dp[rawSlots.length - 1][c] > dp[rawSlots.length - 1][bestLast]) {
      bestLast = c;
    }
  }

  const chosenIndices = new Array<number>(rawSlots.length);
  chosenIndices[rawSlots.length - 1] = bestLast;
  for (let t = rawSlots.length - 1; t > 0; t--) {
    chosenIndices[t - 1] = back[t][chosenIndices[t]];
  }

  return rawSlots.map((s, idx) => {
    const chord = workingPalette[chosenIndices[idx]];
    return {
      measureIndex: s.measureIndex,
      slotIndexInMeasure: s.slotIndexInMeasure,
      startStep: s.startStep,
      durationSteps: s.durationSteps,
      chordName: chord.name,
      rootPc: chord.rootPc,
      tonePcs: chord.tonePcs,
    };
  });
}

function getMaxAllowedPitchForWindow(
  melodyNotes: NoteEvent[],
  startStep: number,
  endStep: number
): number {
  let minMelody: number | null = null;
  for (const n of melodyNotes) {
    if (n.startStep < endStep && n.startStep + n.durationSteps > startStep) {
      if (minMelody === null || n.pitch < minMelody) {
        minMelody = n.pitch;
      }
    }
  }
  if (minMelody === null) return LEFT_HAND_MAX_PITCH;
  return Math.max(
    LEFT_HAND_MIN_PITCH,
    Math.min(LEFT_HAND_MAX_PITCH, minMelody - 2)
  );
}

function pickPitchInRange(
  pc: number,
  minMidi: number,
  maxMidi: number,
  targetMidi: number
): number {
  const effectiveMin = Math.max(LEFT_HAND_MIN_PITCH, minMidi);
  const candidates: number[] = [];
  for (let oct = 1; oct <= 5; oct++) {
    const midi = (oct + 1) * 12 + pc;
    if (midi >= effectiveMin && midi <= maxMidi) {
      candidates.push(midi);
    }
  }
  // Fallback across the full physical left-hand floor if preferred floor is too tight for a low melody
  if (candidates.length === 0 && effectiveMin > LEFT_HAND_MIN_PITCH) {
    for (let oct = 1; oct <= 5; oct++) {
      const midi = (oct + 1) * 12 + pc;
      if (midi >= LEFT_HAND_MIN_PITCH && midi <= maxMidi) {
        candidates.push(midi);
      }
    }
  }
  if (candidates.length === 0) {
    let p = 48 + pc;
    while (p > maxMidi && p - 12 >= LEFT_HAND_MIN_PITCH) p -= 12;
    while (p < LEFT_HAND_MIN_PITCH && p + 12 <= maxMidi) p += 12;
    return Math.max(LEFT_HAND_MIN_PITCH, Math.min(maxMidi, p));
  }

  let best = candidates[0];
  let bestDist = Math.abs(best - targetMidi);
  for (let i = 1; i < candidates.length; i++) {
    const d = Math.abs(candidates[i] - targetMidi);
    if (d < bestDist) {
      best = candidates[i];
      bestDist = d;
    }
  }
  return best;
}

/**
 * Picks [root, fifth] (or bright octave-3 [root, third] in tight C4 windows)
 * with root strictly as the lowest pitch and all notes <= maxAllowedPitch.
 */
function pickRootFifthBass(
  rootPc: number,
  thirdPc: number,
  fifthPc: number,
  maxAllowedPitch: number
): [number, number] {
  const fifthInt = (fifthPc - rootPc + 12) % 12 || 7;
  const thirdInt = (thirdPc - rootPc + 12) % 12 || 4;
  let root = pickPitchInRange(
    rootPc,
    LEFT_HAND_PREFERRED_MIN_PITCH,
    maxAllowedPitch,
    51
  );
  if (root + fifthInt <= maxAllowedPitch) {
    return [root, root + fifthInt];
  }
  if (root >= 48 && root + thirdInt <= maxAllowedPitch) {
    return [root, root + thirdInt];
  }
  if (root - 12 >= LEFT_HAND_MIN_PITCH) {
    root -= 12;
  }
  const fifth = root + fifthInt;
  if (fifth <= maxAllowedPitch) {
    return [root, fifth];
  }
  return [root, root];
}

/**
 * Picks root-position triad [root, third, fifth/seventh] with root strictly on bottom,
 * span <= 12, and all pitches <= maxAllowedPitch, centered cleanly inside the bass staff.
 */
function pickRootPositionTriad(
  tonePcs: number[],
  maxAllowedPitch: number,
  targetRootMidi = 51
): number[] {
  const rootPc = tonePcs[0];
  const thirdPc = tonePcs[1];
  const topPc = tonePcs.length >= 4 ? tonePcs[3] : tonePcs[2];
  const thirdInt = (thirdPc - rootPc + 12) % 12 || 4;
  const topInt = (topPc - rootPc + 12) % 12 || 7;

  let root = pickPitchInRange(
    rootPc,
    LEFT_HAND_PREFERRED_MIN_PITCH,
    maxAllowedPitch,
    targetRootMidi
  );
  if (root + topInt > maxAllowedPitch) {
    if (root - 12 >= LEFT_HAND_PREFERRED_MIN_PITCH) {
      root -= 12;
    } else if (
      (root < 48 || root + thirdInt > maxAllowedPitch) &&
      root - 12 >= LEFT_HAND_MIN_PITCH
    ) {
      root -= 12;
    }
  }

  const pitches = [root];
  const thirdMidi = root + thirdInt;
  const topMidi = root + topInt;
  if (thirdMidi <= maxAllowedPitch && thirdMidi - root <= 12) {
    pitches.push(thirdMidi);
  }
  if (topMidi <= maxAllowedPitch && topMidi - root <= 12 && topMidi !== thirdMidi) {
    pitches.push(topMidi);
  }
  return pitches;
}

function makeLeftNote(
  pitch: number,
  startStep: number,
  durationSteps: number,
  velocity = 66
): NoteEvent {
  return {
    id: generateNoteId(),
    pitch,
    startStep,
    durationSteps,
    velocity,
  };
}

/**
 * Synthesizes ergonomic left-hand NoteEvents from pre-assigned chord slots.
 */
function synthesizeLeftHandNotes(
  melody: NoteEvent[],
  chordSlots: ChordSlot[],
  difficulty: LeftHandDifficulty,
  variation: number,
  finalMeasureIndex: number
): NoteEvent[] {
  if (chordSlots.length === 0) return [];

  const slotsByMeasure = new Map<number, ChordSlot[]>();
  for (const slot of chordSlots) {
    const arr = slotsByMeasure.get(slot.measureIndex) ?? [];
    arr.push(slot);
    slotsByMeasure.set(slot.measureIndex, arr);
  }

  const notes: NoteEvent[] = [];

  // Level 1: Single bass root per measure or per half-bar chord change (monophonic)
  if (difficulty === 1) {
    for (const slots of slotsByMeasure.values()) {
      const sameChordAcrossBar =
        slots.length === 2 && slots[0].chordName === slots[1].chordName;

      if (sameChordAcrossBar && variation !== 1) {
        const start = slots[0].startStep;
        const dur = slots[0].durationSteps + slots[1].durationSteps;
        const maxP = getMaxAllowedPitchForWindow(melody, start, start + dur);
        const bass = pickPitchInRange(slots[0].rootPc, 45, maxP, 51);
        notes.push(makeLeftNote(bass, start, dur, 70));
      } else {
        for (const slot of slots) {
          const maxP = getMaxAllowedPitchForWindow(
            melody,
            slot.startStep,
            slot.startStep + slot.durationSteps
          );
          const bass = pickPitchInRange(slot.rootPc, 45, maxP, 51);
          notes.push(makeLeftNote(bass, slot.startStep, slot.durationSteps, 70));
        }
      }
    }

    return notes;
  }

  for (let i = 0; i < chordSlots.length; i++) {
    const slot = chordSlots[i];
    const isFinalSlot =
      slot.measureIndex === finalMeasureIndex &&
      (slot.slotIndexInMeasure === 1 ||
        (slotsByMeasure.get(slot.measureIndex)?.length ?? 1) === 1);
    const fifthPc = slot.tonePcs[2] ?? (slot.rootPc + 7) % 12;
    const thirdPc = slot.tonePcs[1] ?? (slot.rootPc + 4) % 12;
    const slotStart = slot.startStep;
    const slotEnd = slot.startStep + slot.durationSteps;
    const maxP = getMaxAllowedPitchForWindow(melody, slotStart, slotEnd);

    if (difficulty === 2) {
      const [root, fifth] = pickRootFifthBass(slot.rootPc, thirdPc, fifthPc, maxP);
      if (isFinalSlot || variation === 0 || slot.durationSteps < 8) {
        notes.push(makeLeftNote(root, slotStart, slot.durationSteps, 70));
        if (fifth !== root) {
          notes.push(makeLeftNote(fifth, slotStart, slot.durationSteps, 62));
        }
      } else if (variation === 1) {
        // Steady alternating root -> fifth
        const halfDur = Math.floor(slot.durationSteps / 2);
        notes.push(makeLeftNote(root, slotStart, halfDur, 70));
        notes.push(makeLeftNote(fifth, slotStart + halfDur, slot.durationSteps - halfDur, 62));
      } else {
        // Root quarter followed by gentle root+fifth quarter
        const halfDur = Math.floor(slot.durationSteps / 2);
        notes.push(makeLeftNote(root, slotStart, halfDur, 70));
        notes.push(makeLeftNote(root, slotStart + halfDur, slot.durationSteps - halfDur, 62));
        if (fifth !== root) {
          notes.push(makeLeftNote(fifth, slotStart + halfDur, slot.durationSteps - halfDur, 60));
        }
      }
      continue;
    }

    const triad = pickRootPositionTriad(slot.tonePcs, maxP, 51);
    const rootNote = triad[0];
    const thirdNote = triad[1] ?? rootNote;
    const topNote = triad[triad.length - 1];

    if (difficulty === 3) {
      if (isFinalSlot || slot.durationSteps < 8) {
        triad.forEach((p, idx) => {
          notes.push(makeLeftNote(p, slotStart, slot.durationSteps, idx === 0 ? 70 : 62));
        });
      } else if (variation === 0) {
        // Root-anchored Alberti bass: root - top - mid - top
        const pattern = [rootNote, topNote, thirdNote, topNote];
        for (let stepIdx = 0; stepIdx < 4; stepIdx++) {
          const t = slotStart + stepIdx * 2;
          if (t + 2 <= slotEnd) {
            notes.push(makeLeftNote(pattern[stepIdx], t, 2, stepIdx === 0 ? 70 : 58));
          }
        }
      } else if (variation === 1) {
        // Ballad pop: bass root (quarter) + warm upper chord (quarter)
        notes.push(makeLeftNote(rootNote, slotStart, 4, 70));
        const upperVoices = triad.length > 1 ? triad.slice(1) : [rootNote];
        for (const p of upperVoices) {
          notes.push(makeLeftNote(p, slotStart + 4, 4, 62));
        }
      } else {
        // Broken root-position arpeggio: root - third - top - third
        const pattern = [rootNote, thirdNote, topNote, thirdNote];
        for (let stepIdx = 0; stepIdx < 4; stepIdx++) {
          const t = slotStart + stepIdx * 2;
          if (t + 2 <= slotEnd) {
            notes.push(makeLeftNote(pattern[stepIdx], t, 2, stepIdx === 0 ? 70 : 60));
          }
        }
      }
      continue;
    }

    // Level 4: Warm bass root (centered in G2..F#3) + ascending arpeggio / syncopated accompaniment
    const lowBass = pickPitchInRange(
      slot.rootPc,
      LEFT_HAND_PREFERRED_MIN_PITCH,
      maxP,
      48
    );

    if (isFinalSlot) {
      notes.push(makeLeftNote(lowBass, slotStart, slot.durationSteps, 72));
      const upper = triad.filter((p) => p !== lowBass && p >= lowBass && p - lowBass <= 12);
      if (upper.length > 0) {
        for (const p of upper) {
          notes.push(makeLeftNote(p, slotStart, slot.durationSteps, 62));
        }
      } else {
        const fifthInt = (fifthPc - slot.rootPc + 12) % 12 || 7;
        if (lowBass + fifthInt <= maxP) {
          notes.push(makeLeftNote(lowBass + fifthInt, slotStart, slot.durationSteps, 62));
        }
      }
      continue;
    }

    if (slot.durationSteps < 8) {
      notes.push(makeLeftNote(lowBass, slotStart, slot.durationSteps, 72));
      continue;
    }

    if (variation === 0) {
      // Flowing ascending 8th-note ballad arpeggio
      const fifthInt = (fifthPc - slot.rootPc + 12) % 12 || 7;
      const thirdInt = (thirdPc - slot.rootPc + 12) % 12 || 4;
      const seq: number[] =
        lowBass + 12 <= maxP
          ? (() => {
              const p1 = lowBass + fifthInt;
              const p2 = lowBass + 12;
              const p3Candidate = lowBass + 12 + thirdInt;
              const p3 = p3Candidate <= maxP ? p3Candidate : p1;
              return [lowBass, p1, p2, p3];
            })()
          : (() => {
              const pThird = lowBass + thirdInt <= maxP ? lowBass + thirdInt : lowBass;
              const pFifth = lowBass + fifthInt <= maxP ? lowBass + fifthInt : pThird;
              return [lowBass, pThird, pFifth, pThird];
            })();
      for (let stepIdx = 0; stepIdx < 4; stepIdx++) {
        notes.push(
          makeLeftNote(seq[stepIdx], slotStart + stepIdx * 2, 2, stepIdx === 0 ? 72 : 60)
        );
      }
    } else if (variation === 1) {
      // Syncopated pop piano: low bass (4) + upper chord (2) + low bass pickup (2)
      notes.push(makeLeftNote(lowBass, slotStart, 4, 72));
      const midChord = triad.filter((p) => p - triad[0] <= 12);
      for (const p of midChord) {
        notes.push(makeLeftNote(p, slotStart + 4, 2, 62));
      }
      notes.push(makeLeftNote(lowBass, slotStart + 6, 2, 64));
    } else {
      // Expressive ballad stride-lite: low bass (4) + upper triad (2) + upper dyad (2)
      notes.push(makeLeftNote(lowBass, slotStart, 4, 72));
      for (const p of triad) {
        notes.push(makeLeftNote(p, slotStart + 4, 2, 62));
      }
      const upperTop = triad[triad.length - 1];
      const upperMid = triad[Math.max(0, triad.length - 2)];
      notes.push(makeLeftNote(upperTop, slotStart + 6, 2, 60));
      if (upperMid !== upperTop) {
        notes.push(makeLeftNote(upperMid, slotStart + 6, 2, 58));
      }
    }
  }

  return notes;
}

function getMeasureSlotBounds(
  song: Song,
  measureIndex: number,
  scope: ChordSlotScope
): { slotStart: number; slotEnd: number } {
  const ticksPerMeasure = getTicksPerMeasure(song.timeSignature);
  const mStart = measureIndex * ticksPerMeasure;
  if (scope === 'first' && ticksPerMeasure === 16) {
    return { slotStart: mStart, slotEnd: mStart + 8 };
  }
  if (scope === 'second' && ticksPerMeasure === 16) {
    return { slotStart: mStart + 8, slotEnd: mStart + 16 };
  }
  return { slotStart: mStart, slotEnd: mStart + ticksPerMeasure };
}

/**
 * Scores and categorizes all key chords into `'selected'`, `'recommended'`, and `'other'`
 * tiers for the interactive Chord Picker popover.
 */
export function getChordCandidatesForSlot(
  song: Song,
  measureIndex: number,
  scope: ChordSlotScope,
  currentChordName: string,
  variationIndex = 0
): ChordCandidateInfo[] {
  const { key, palette } = resolveKeyAndPalette(song);
  const { slotStart, slotEnd } = getMeasureSlotBounds(song, measureIndex, scope);
  const melody = song.tracks.melody;
  const variation = ((variationIndex % 3) + 3) % 3;
  const isFirst = measureIndex === 0 && scope !== 'second';
  const isLast = measureIndex === song.measureCount - 1 && scope !== 'first';

  const scored = palette.map((chord) => {
    const emission = scoreChordEmission(
      chord,
      key,
      melody,
      slotStart,
      slotEnd,
      isFirst,
      isLast,
      variation
    );
    const clashes = emission.hasMelody
      ? hasSevereAnchorClash(chord, melody, slotStart, slotEnd)
      : false;
    return { chord, emission, clashes };
  });

  const bestScore = scored.reduce(
    (max, item) => (item.emission.score > max ? item.emission.score : max),
    -Infinity
  );

  const candidates: ChordCandidateInfo[] = scored.map(({ chord, emission, clashes }) => {
    let tier: ChordCandidateTier = 'other';
    if (chord.name === currentChordName) {
      tier = 'selected';
    } else if (!emission.hasMelody) {
      if (chord.diatonic) {
        tier = 'recommended';
      }
    } else if (
      !clashes &&
      ((chord.diatonic && emission.score >= 0) ||
        (emission.score >= bestScore - 5.5 && emission.score > -1.0))
    ) {
      tier = 'recommended';
    }

    return {
      chordName: chord.name,
      rootPc: chord.rootPc,
      tonePcs: chord.tonePcs,
      diatonic: chord.diatonic,
      score: emission.score,
      tier,
    };
  });

  const tierOrder: Record<ChordCandidateTier, number> = {
    selected: 0,
    recommended: 1,
    other: 2,
  };

  candidates.sort((a, b) => {
    if (tierOrder[a.tier] !== tierOrder[b.tier]) {
      return tierOrder[a.tier] - tierOrder[b.tier];
    }
    if (a.tier === 'other' && a.diatonic !== b.diatonic) {
      return a.diatonic ? -1 : 1;
    }
    return b.score - a.score;
  });

  return candidates;
}

function findChordDefAcrossKeys(
  chordName: string,
  primaryPalette: ChordDef[]
): ChordDef | undefined {
  const direct = primaryPalette.find((c) => c.name === chordName);
  if (direct) return direct;
  for (const candidateKey of KEY_CANDIDATES) {
    const found = buildPaletteForKey(candidateKey).find((c) => c.name === chordName);
    if (found) return found;
  }
  return undefined;
}

/**
 * Re-voices ONLY `options.measureIndex`'s left-hand accompaniment to the selected chord,
 * leaving all other measures' left-hand notes and chord labels intact.
 */
export function revoiceChordSlotInSong(
  song: Song,
  options: RevoiceChordSlotOptions
): RevoiceChordSlotResult | null {
  if (options.measureIndex < 0 || options.measureIndex >= song.measureCount) {
    return null;
  }

  const { palette } = resolveKeyAndPalette(song);
  const chosenDef = findChordDefAcrossKeys(options.chordName, palette);
  if (!chosenDef) return null;

  const ticksPerMeasure = getTicksPerMeasure(song.timeSignature);
  const mStart = options.measureIndex * ticksPerMeasure;
  const mEnd = mStart + ticksPerMeasure;
  const variation = ((options.variationIndex ?? 0) % 3 + 3) % 3;
  const difficulty: LeftHandDifficulty =
    song.arrangementMeta?.difficulty ?? options.difficulty ?? 2;

  const prevChords = Array.from(
    { length: song.measureCount },
    (_, idx) => song.arrangementMeta?.chordsByMeasure?.[idx] ?? ''
  );
  const currentText = prevChords[options.measureIndex] ?? '';
  const parts = currentText
    .split(' / ')
    .map((p) => p.trim())
    .filter(Boolean);

  let nextScope: ChordSlotScope = options.scope;
  let nextMeasureChordText = chosenDef.name;
  const slotsForMeasure: ChordSlot[] = [];

  if (options.scope === 'first' && parts.length >= 2 && ticksPerMeasure === 16) {
    const secondDef = findChordDefAcrossKeys(parts[1], palette);
    if (parts[1] === chosenDef.name || !secondDef) {
      nextScope = 'full';
      nextMeasureChordText = chosenDef.name;
    } else {
      nextScope = 'first';
      nextMeasureChordText = `${chosenDef.name} / ${secondDef.name}`;
      slotsForMeasure.push(
        {
          measureIndex: options.measureIndex,
          slotIndexInMeasure: 0,
          startStep: mStart,
          durationSteps: 8,
          chordName: chosenDef.name,
          rootPc: chosenDef.rootPc,
          tonePcs: chosenDef.tonePcs,
        },
        {
          measureIndex: options.measureIndex,
          slotIndexInMeasure: 1,
          startStep: mStart + 8,
          durationSteps: 8,
          chordName: secondDef.name,
          rootPc: secondDef.rootPc,
          tonePcs: secondDef.tonePcs,
        }
      );
    }
  } else if (options.scope === 'second' && parts.length >= 2 && ticksPerMeasure === 16) {
    const firstDef = findChordDefAcrossKeys(parts[0], palette);
    if (parts[0] === chosenDef.name || !firstDef) {
      nextScope = 'full';
      nextMeasureChordText = chosenDef.name;
    } else {
      nextScope = 'second';
      nextMeasureChordText = `${firstDef.name} / ${chosenDef.name}`;
      slotsForMeasure.push(
        {
          measureIndex: options.measureIndex,
          slotIndexInMeasure: 0,
          startStep: mStart,
          durationSteps: 8,
          chordName: firstDef.name,
          rootPc: firstDef.rootPc,
          tonePcs: firstDef.tonePcs,
        },
        {
          measureIndex: options.measureIndex,
          slotIndexInMeasure: 1,
          startStep: mStart + 8,
          durationSteps: 8,
          chordName: chosenDef.name,
          rootPc: chosenDef.rootPc,
          tonePcs: chosenDef.tonePcs,
        }
      );
    }
  }

  if (slotsForMeasure.length === 0) {
    if (ticksPerMeasure === 16) {
      slotsForMeasure.push(
        {
          measureIndex: options.measureIndex,
          slotIndexInMeasure: 0,
          startStep: mStart,
          durationSteps: 8,
          chordName: chosenDef.name,
          rootPc: chosenDef.rootPc,
          tonePcs: chosenDef.tonePcs,
        },
        {
          measureIndex: options.measureIndex,
          slotIndexInMeasure: 1,
          startStep: mStart + 8,
          durationSteps: 8,
          chordName: chosenDef.name,
          rootPc: chosenDef.rootPc,
          tonePcs: chosenDef.tonePcs,
        }
      );
    } else {
      slotsForMeasure.push({
        measureIndex: options.measureIndex,
        slotIndexInMeasure: 0,
        startStep: mStart,
        durationSteps: ticksPerMeasure,
        chordName: chosenDef.name,
        rootPc: chosenDef.rootPc,
        tonePcs: chosenDef.tonePcs,
      });
    }
  }

  let finalActiveMeasureIndex = options.measureIndex;
  for (const n of song.tracks.melody) {
    const endM = Math.min(
      song.measureCount - 1,
      Math.floor(Math.max(0, n.startStep + n.durationSteps - 1) / ticksPerMeasure)
    );
    if (endM > finalActiveMeasureIndex) {
      finalActiveMeasureIndex = endM;
    }
  }

  const measureNotes = synthesizeLeftHandNotes(
    song.tracks.melody,
    slotsForMeasure,
    difficulty,
    variation,
    finalActiveMeasureIndex
  );

  // Replace only notes whose attack falls inside this measure
  const preservedNotes = song.tracks.leftHand.filter(
    (n) => n.startStep < mStart || n.startStep >= mEnd
  );
  const nextNotes = [...preservedNotes, ...measureNotes].sort(
    (a, b) => a.startStep - b.startStep || a.pitch - b.pitch
  );

  const nextChords = [...prevChords];
  nextChords[options.measureIndex] = nextMeasureChordText;

  // Audition chord tones for immediate feedback
  const { slotStart, slotEnd } = getMeasureSlotBounds(song, options.measureIndex, nextScope);
  const slotNotes = measureNotes.filter(
    (n) => n.startStep >= slotStart && n.startStep < slotEnd
  );
  const uniquePitches = Array.from(new Set(slotNotes.map((n) => n.pitch))).sort(
    (a, b) => a - b
  );
  const previewPitches = uniquePitches.slice(0, 3);

  return {
    notes: nextNotes,
    chordsByMeasure: nextChords,
    nextScope,
    previewPitches,
  };
}

/**
 * Generates an ergonomic, harmonic left-hand accompaniment for `song` at the requested difficulty.
 */
export function generateLeftHandPart(
  song: Song,
  options: ArrangeLeftHandOptions
): ArrangeLeftHandResult {
  const variation = ((options.variationIndex ?? 0) % 3 + 3) % 3;
  const style: ArrangementMeta['style'] =
    options.difficulty === 4
      ? variation === 0
        ? 'ballad'
        : variation === 1
          ? 'bouncy'
          : 'standard'
      : variation === 1
        ? 'ballad'
        : variation === 2
          ? 'bouncy'
          : 'standard';

  const ticksPerMeasure = getTicksPerMeasure(song.timeSignature);
  const lockedList =
    options.lockedMeasures ?? song.arrangementMeta?.lockedMeasures ?? [];
  const lockedSet = new Set(
    lockedList.filter((m) => m >= 0 && m < song.measureCount)
  );
  const preservedLockedNotes =
    lockedSet.size > 0
      ? song.tracks.leftHand.filter((n) =>
          lockedSet.has(Math.floor(n.startStep / ticksPerMeasure))
        )
      : [];

  const chordSlots = estimateChordSlots(song, variation, Array.from(lockedSet));
  const chordsByMeasure = Array.from({ length: song.measureCount }, (_, m) =>
    lockedSet.has(m) ? song.arrangementMeta?.chordsByMeasure?.[m] ?? '' : ''
  );

  const slotsByMeasure = new Map<number, ChordSlot[]>();
  for (const slot of chordSlots) {
    const arr = slotsByMeasure.get(slot.measureIndex) ?? [];
    arr.push(slot);
    slotsByMeasure.set(slot.measureIndex, arr);
  }
  for (const [mIdx, slots] of slotsByMeasure.entries()) {
    if (lockedSet.has(mIdx)) continue;
    if (slots.length === 1) {
      chordsByMeasure[mIdx] = slots[0].chordName;
    } else if (slots[0].chordName === slots[1].chordName) {
      chordsByMeasure[mIdx] = slots[0].chordName;
    } else {
      chordsByMeasure[mIdx] = `${slots[0].chordName} / ${slots[1].chordName}`;
    }
  }

  if (chordSlots.length === 0) {
    return {
      notes: preservedLockedNotes,
      chordsByMeasure,
      chordSlots,
      style,
    };
  }

  const finalMeasureIndex = chordSlots[chordSlots.length - 1].measureIndex;
  const unlockedSlots = chordSlots.filter((s) => !lockedSet.has(s.measureIndex));
  const unlockedNotes = synthesizeLeftHandNotes(
    song.tracks.melody,
    unlockedSlots,
    options.difficulty,
    variation,
    finalMeasureIndex
  );
  const notes = [...preservedLockedNotes, ...unlockedNotes].sort(
    (a, b) => a.startStep - b.startStep || a.pitch - b.pitch
  );

  return {
    notes,
    chordsByMeasure,
    chordSlots,
    style,
  };
}
