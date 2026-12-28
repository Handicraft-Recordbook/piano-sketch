import type {
  AccidentalType,
  KeySignatureId,
  PartId,
  Song,
} from '../types/music';
import {
  LEFT_HAND_RANGE,
  MELODY_RANGE,
  TICKS_PER_BEAT,
  isBlackKey,
  keyPrefersFlats,
  midiToNoteName,
  midiToSolfegeJa,
} from './pitchUtils';

export type KeyboardRangeMode = 'auto' | 'full';
export type NoteLabelMode = 'cde' | 'solfege' | 'off';
export type FallSpeedPreset = 0.75 | 1 | 1.5 | 2;
export type HitJudgment = 'PERFECT' | 'GREAT' | 'GOOD';

export interface KeyGeometry {
  midi: number;
  isBlack: boolean;
  isC: boolean;
  x: number;
  width: number;
  centerX: number;
}

export interface KeyboardLayout {
  minPitch: number;
  maxPitch: number;
  totalWidth: number;
  whiteKeyWidth: number;
  whiteKeyCount: number;
  keys: KeyGeometry[];
  keyByMidi: Map<number, KeyGeometry>;
}

export interface GameNoteItem {
  id: string;
  pitch: number;
  startStep: number;
  durationSteps: number;
  endStep: number;
  part: PartId;
  accidental?: AccidentalType;
}

export interface HitEvalResult {
  noteId: string;
  judgment: HitJudgment;
  points: number;
  deltaSec: number;
  part: PartId;
}

export function computeSongKeyboardRange(
  song: Pick<Song, 'tracks'>,
  mode: KeyboardRangeMode
): { min: number; max: number } {
  const fullMin = LEFT_HAND_RANGE.min; // 36 (C2)
  const fullMax = MELODY_RANGE.max; // 96 (C7)

  if (mode === 'full') {
    return { min: fullMin, max: fullMax };
  }

  const allNotes = [...song.tracks.melody, ...song.tracks.leftHand];
  if (allNotes.length === 0) {
    return { min: 48, max: 84 }; // C3..C6
  }

  let rawMin = allNotes[0].pitch;
  let rawMax = allNotes[0].pitch;
  for (let i = 1; i < allNotes.length; i++) {
    const p = allNotes[i].pitch;
    if (p < rawMin) rawMin = p;
    if (p > rawMax) rawMax = p;
  }

  let min = Math.floor((rawMin - 3) / 12) * 12;
  let max = Math.ceil((rawMax + 3) / 12) * 12;

  min = Math.max(fullMin, min);
  max = Math.min(fullMax, max);

  // Enforce minimum 2-octave span symmetrically inside [36, 96]
  while (max - min < 24 && (min > fullMin || max < fullMax)) {
    if (min > fullMin && (max - min < 24)) {
      min = Math.max(fullMin, min - 12);
    }
    if (max < fullMax && (max - min < 24)) {
      max = Math.min(fullMax, max + 12);
    }
  }

  if (isBlackKey(min)) min = Math.max(fullMin, min - 1);
  if (isBlackKey(max)) max = Math.min(fullMax, max + 1);

  return { min, max };
}

export function computeKeyboardLayout(
  minPitch: number,
  maxPitch: number,
  totalWidth: number
): KeyboardLayout {
  let min = Math.round(minPitch);
  let max = Math.round(maxPitch);
  if (min > max) {
    const tmp = min;
    min = max;
    max = tmp;
  }
  if (isBlackKey(min)) min -= 1;
  if (isBlackKey(max)) max += 1;

  const safeWidth = Math.max(1, totalWidth);
  let whiteKeyCount = 0;
  for (let midi = min; midi <= max; midi++) {
    if (!isBlackKey(midi)) whiteKeyCount += 1;
  }
  whiteKeyCount = Math.max(1, whiteKeyCount);
  const whiteKeyWidth = safeWidth / whiteKeyCount;

  const keys: KeyGeometry[] = [];
  const keyByMidi = new Map<number, KeyGeometry>();
  const whiteRightEdgeByMidi = new Map<number, number>();

  let whiteIdx = 0;
  for (let midi = min; midi <= max; midi++) {
    if (!isBlackKey(midi)) {
      const x = whiteIdx * whiteKeyWidth;
      const geom: KeyGeometry = {
        midi,
        isBlack: false,
        isC: ((midi % 12) + 12) % 12 === 0,
        x,
        width: whiteKeyWidth,
        centerX: x + whiteKeyWidth / 2,
      };
      keys.push(geom);
      keyByMidi.set(midi, geom);
      whiteRightEdgeByMidi.set(midi, x + whiteKeyWidth);
      whiteIdx += 1;
    }
  }

  const blackWidth = whiteKeyWidth * 0.62;
  for (let midi = min; midi <= max; midi++) {
    if (!isBlackKey(midi)) continue;
    const pc = ((midi % 12) + 12) % 12;
    const seamX = whiteRightEdgeByMidi.get(midi - 1) ?? 0;
    let shift = 0;
    if (pc === 1 || pc === 6) {
      shift = -0.04 * whiteKeyWidth;
    } else if (pc === 3 || pc === 10) {
      shift = 0.04 * whiteKeyWidth;
    }
    const rawCenterX = seamX + shift;
    const x = Math.max(0, Math.min(safeWidth - blackWidth, rawCenterX - blackWidth / 2));
    const geom: KeyGeometry = {
      midi,
      isBlack: true,
      isC: false,
      x,
      width: blackWidth,
      centerX: x + blackWidth / 2,
    };
    keys.push(geom);
    keyByMidi.set(midi, geom);
  }

  return {
    minPitch: min,
    maxPitch: max,
    totalWidth: safeWidth,
    whiteKeyWidth,
    whiteKeyCount,
    keys,
    keyByMidi,
  };
}

export function projectHighwayPoint(
  xBase: number,
  progress: number,
  width: number,
  highwayHeight: number,
  topScale = 0.84
): { x: number; y: number; scale: number } {
  const scale = topScale + (1 - topScale) * progress;
  const x = width / 2 + (xBase - width / 2) * scale;
  const y = highwayHeight * (progress * (0.78 + 0.22 * progress));
  return { x, y, scale };
}

export function formatGameNoteLabel(
  midi: number,
  mode: NoteLabelMode,
  accidental?: AccidentalType,
  keySignature?: KeySignatureId,
  includeOctaveOnC = false
): string {
  if (mode === 'off') return '';

  const effectiveAccidental: AccidentalType | undefined =
    accidental ??
    (keySignature !== undefined && keyPrefersFlats(keySignature)
      ? 'flat'
      : undefined);

  if (mode === 'solfege') {
    return midiToSolfegeJa(midi, effectiveAccidental);
  }

  const fullName = midiToNoteName(midi, effectiveAccidental);
  const pretty = fullName.replace('#', '♯').replace('b', '♭');
  const pc = ((midi % 12) + 12) % 12;
  if (includeOctaveOnC && pc === 0) {
    return pretty;
  }
  return pretty.replace(/\d+$/, '');
}

export function evaluateNoteHit(params: {
  pitch: number;
  currentStep: number;
  tempo: number;
  notes: GameNoteItem[];
  judgedIds: ReadonlySet<string>;
}): HitEvalResult | null {
  const { pitch, currentStep, tempo, notes, judgedIds } = params;
  const safeTempo = Math.max(1, tempo);
  const secondsPerStep = 60 / (safeTempo * TICKS_PER_BEAT);

  let bestNote: GameNoteItem | null = null;
  let bestDeltaSec = Infinity;

  for (let i = 0; i < notes.length; i++) {
    const note = notes[i];
    if (note.pitch !== pitch) continue;
    if (judgedIds.has(note.id)) continue;
    const deltaSec = Math.abs((note.startStep - currentStep) * secondsPerStep);
    if (deltaSec <= 0.32 && deltaSec < bestDeltaSec) {
      bestDeltaSec = deltaSec;
      bestNote = note;
    }
  }

  if (!bestNote) return null;

  let judgment: HitJudgment;
  let points: number;
  if (bestDeltaSec <= 0.1) {
    judgment = 'PERFECT';
    points = 100;
  } else if (bestDeltaSec <= 0.2) {
    judgment = 'GREAT';
    points = 70;
  } else {
    judgment = 'GOOD';
    points = 40;
  }

  return {
    noteId: bestNote.id,
    judgment,
    points,
    deltaSec: bestDeltaSec,
    part: bestNote.part,
  };
}
