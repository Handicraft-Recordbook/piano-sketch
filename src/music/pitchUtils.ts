import type {
  AccidentalType,
  KeySignatureId,
  Song,
  TimeSignature,
} from '../types/music';

/** Internal time resolution: 16th-note ticks per quarter-note beat. */
export const TICKS_PER_BEAT = 4;

/** UI grid column resolution: 8th-note = 2 internal ticks. */
export const UI_STEP_TICKS = 2;

export const MELODY_RANGE = { min: 55, max: 84 } as const; // G3 .. C6
export const LEFT_HAND_RANGE = { min: 36, max: 62 } as const; // C2 .. D4

export const MIN_MEASURE_COUNT = 4;
export const MAX_MEASURE_COUNT = 128;

export interface KeySignatureOption {
  id: KeySignatureId;
  mode: 'major' | 'minor';
  tonicPc: number;
  label: string;
  shortLabel: string;
  accidentals: Partial<Record<string, '#' | 'b'>>;
  prefersFlats: boolean;
}

export const KEY_SIGNATURE_OPTIONS: ReadonlyArray<KeySignatureOption> = [
  // 12 Major Keys
  {
    id: 'C',
    mode: 'major',
    tonicPc: 0,
    label: 'ハ長調 (C)',
    shortLabel: 'ハ長調',
    accidentals: {},
    prefersFlats: false,
  },
  {
    id: 'G',
    mode: 'major',
    tonicPc: 7,
    label: 'ト長調 (G ♯1)',
    shortLabel: 'ト長調',
    accidentals: { f: '#' },
    prefersFlats: false,
  },
  {
    id: 'D',
    mode: 'major',
    tonicPc: 2,
    label: 'ニ長調 (D ♯2)',
    shortLabel: 'ニ長調',
    accidentals: { f: '#', c: '#' },
    prefersFlats: false,
  },
  {
    id: 'A',
    mode: 'major',
    tonicPc: 9,
    label: 'イ長調 (A ♯3)',
    shortLabel: 'イ長調',
    accidentals: { f: '#', c: '#', g: '#' },
    prefersFlats: false,
  },
  {
    id: 'E',
    mode: 'major',
    tonicPc: 4,
    label: 'ホ長調 (E ♯4)',
    shortLabel: 'ホ長調',
    accidentals: { f: '#', c: '#', g: '#', d: '#' },
    prefersFlats: false,
  },
  {
    id: 'B',
    mode: 'major',
    tonicPc: 11,
    label: 'ロ長調 (B ♯5)',
    shortLabel: 'ロ長調',
    accidentals: { f: '#', c: '#', g: '#', d: '#', a: '#' },
    prefersFlats: false,
  },
  {
    id: 'F#',
    mode: 'major',
    tonicPc: 6,
    label: '嬰ヘ長調 (F♯ ♯6)',
    shortLabel: '嬰ヘ長調',
    accidentals: { f: '#', c: '#', g: '#', d: '#', a: '#', e: '#' },
    prefersFlats: false,
  },
  {
    id: 'F',
    mode: 'major',
    tonicPc: 5,
    label: 'ヘ長調 (F ♭1)',
    shortLabel: 'ヘ長調',
    accidentals: { b: 'b' },
    prefersFlats: true,
  },
  {
    id: 'Bb',
    mode: 'major',
    tonicPc: 10,
    label: '変ロ長調 (B♭ ♭2)',
    shortLabel: '変ロ長調',
    accidentals: { b: 'b', e: 'b' },
    prefersFlats: true,
  },
  {
    id: 'Eb',
    mode: 'major',
    tonicPc: 3,
    label: '変ホ長調 (E♭ ♭3)',
    shortLabel: '変ホ長調',
    accidentals: { b: 'b', e: 'b', a: 'b' },
    prefersFlats: true,
  },
  {
    id: 'Ab',
    mode: 'major',
    tonicPc: 8,
    label: '変イ長調 (A♭ ♭4)',
    shortLabel: '変イ長調',
    accidentals: { b: 'b', e: 'b', a: 'b', d: 'b' },
    prefersFlats: true,
  },
  {
    id: 'Db',
    mode: 'major',
    tonicPc: 1,
    label: '変ニ長調 (D♭ ♭5)',
    shortLabel: '変ニ長調',
    accidentals: { b: 'b', e: 'b', a: 'b', d: 'b', g: 'b' },
    prefersFlats: true,
  },
  // 12 Minor Keys
  {
    id: 'Am',
    mode: 'minor',
    tonicPc: 9,
    label: 'イ短調 (Am)',
    shortLabel: 'イ短調',
    accidentals: {},
    prefersFlats: false,
  },
  {
    id: 'Em',
    mode: 'minor',
    tonicPc: 4,
    label: 'ホ短調 (Em ♯1)',
    shortLabel: 'ホ短調',
    accidentals: { f: '#' },
    prefersFlats: false,
  },
  {
    id: 'Bm',
    mode: 'minor',
    tonicPc: 11,
    label: 'ロ短調 (Bm ♯2)',
    shortLabel: 'ロ短調',
    accidentals: { f: '#', c: '#' },
    prefersFlats: false,
  },
  {
    id: 'F#m',
    mode: 'minor',
    tonicPc: 6,
    label: '嬰ヘ短調 (F♯m ♯3)',
    shortLabel: '嬰ヘ短調',
    accidentals: { f: '#', c: '#', g: '#' },
    prefersFlats: false,
  },
  {
    id: 'C#m',
    mode: 'minor',
    tonicPc: 1,
    label: '嬰ハ短調 (C♯m ♯4)',
    shortLabel: '嬰ハ短調',
    accidentals: { f: '#', c: '#', g: '#', d: '#' },
    prefersFlats: false,
  },
  {
    id: 'G#m',
    mode: 'minor',
    tonicPc: 8,
    label: '嬰ト短調 (G♯m ♯5)',
    shortLabel: '嬰ト短調',
    accidentals: { f: '#', c: '#', g: '#', d: '#', a: '#' },
    prefersFlats: false,
  },
  {
    id: 'Dm',
    mode: 'minor',
    tonicPc: 2,
    label: 'ニ短調 (Dm ♭1)',
    shortLabel: 'ニ短調',
    accidentals: { b: 'b' },
    prefersFlats: true,
  },
  {
    id: 'Gm',
    mode: 'minor',
    tonicPc: 7,
    label: 'ト短調 (Gm ♭2)',
    shortLabel: 'ト短調',
    accidentals: { b: 'b', e: 'b' },
    prefersFlats: true,
  },
  {
    id: 'Cm',
    mode: 'minor',
    tonicPc: 0,
    label: 'ハ短調 (Cm ♭3)',
    shortLabel: 'ハ短調',
    accidentals: { b: 'b', e: 'b', a: 'b' },
    prefersFlats: true,
  },
  {
    id: 'Fm',
    mode: 'minor',
    tonicPc: 5,
    label: 'ヘ短調 (Fm ♭4)',
    shortLabel: 'ヘ短調',
    accidentals: { b: 'b', e: 'b', a: 'b', d: 'b' },
    prefersFlats: true,
  },
  {
    id: 'Bbm',
    mode: 'minor',
    tonicPc: 10,
    label: '変ロ短調 (B♭m ♭5)',
    shortLabel: '変ロ短調',
    accidentals: { b: 'b', e: 'b', a: 'b', d: 'b', g: 'b' },
    prefersFlats: true,
  },
  {
    id: 'Ebm',
    mode: 'minor',
    tonicPc: 3,
    label: '変ホ短調 (E♭m ♭6)',
    shortLabel: '変ホ短調',
    accidentals: { b: 'b', e: 'b', a: 'b', d: 'b', g: 'b', c: 'b' },
    prefersFlats: true,
  },
];

const KEY_OPTION_BY_ID = new Map<KeySignatureId, KeySignatureOption>(
  KEY_SIGNATURE_OPTIONS.map((opt) => [opt.id, opt])
);

export function getKeySignatureOption(keySignature: KeySignatureId): KeySignatureOption {
  return KEY_OPTION_BY_ID.get(keySignature) ?? KEY_SIGNATURE_OPTIONS[0];
}

export function getDefaultAccidentalForKey(
  diatonic: string,
  keySignature: KeySignatureId
): '#' | 'b' | 'n' {
  const opt = KEY_OPTION_BY_ID.get(keySignature);
  return opt?.accidentals[diatonic] ?? 'n';
}

export function keyPrefersFlats(keySignature: KeySignatureId): boolean {
  return KEY_OPTION_BY_ID.get(keySignature)?.prefersFlats ?? false;
}

const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;

const SOLFEGE_SHARP_JA = [
  'ド',
  'ド♯',
  'レ',
  'レ♯',
  'ミ',
  'ファ',
  'ファ♯',
  'ソ',
  'ソ♯',
  'ラ',
  'ラ♯',
  'シ',
] as const;

const SOLFEGE_FLAT_JA = [
  'ド',
  'レ♭',
  'レ',
  'ミ♭',
  'ミ',
  'ファ',
  'ソ♭',
  'ソ',
  'ラ♭',
  'ラ',
  'シ♭',
  'シ',
] as const;

const BLACK_KEY_PITCH_CLASSES = new Set([1, 3, 6, 8, 10]);

export function getTicksPerMeasure(ts: TimeSignature): number {
  return Math.round((ts.numerator * 16) / ts.denominator);
}

export function getTotalTicks(song: Pick<Song, 'measureCount' | 'timeSignature'>): number {
  return song.measureCount * getTicksPerMeasure(song.timeSignature);
}

/**
 * Computes the end tick of the last entered note across melody and left hand.
 * Falls back to full song length when both tracks are empty.
 */
export function getPlaybackEndTicks(
  song: Pick<Song, 'measureCount' | 'timeSignature' | 'tracks'>
): number {
  const totalTicks = getTotalTicks(song);
  const allNotes = [...song.tracks.melody, ...song.tracks.leftHand];
  if (allNotes.length === 0) return totalTicks;

  let maxEnd = 0;
  for (let i = 0; i < allNotes.length; i++) {
    const end = allNotes[i].startStep + allNotes[i].durationSteps;
    if (end > maxEnd) maxEnd = end;
  }
  return Math.max(UI_STEP_TICKS, Math.min(totalTicks, maxEnd));
}

export function isBlackKey(midi: number): boolean {
  const pc = ((midi % 12) + 12) % 12;
  return BLACK_KEY_PITCH_CLASSES.has(pc);
}

export function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function midiToNoteName(midi: number, accidental?: AccidentalType): string {
  const pc = ((midi % 12) + 12) % 12;
  const octave = Math.floor(midi / 12) - 1;
  const name = accidental === 'flat' ? FLAT_NAMES[pc] : SHARP_NAMES[pc];
  return `${name}${octave}`;
}

export function midiToSolfegeJa(midi: number, accidental?: AccidentalType): string {
  const pc = ((midi % 12) + 12) % 12;
  return accidental === 'flat' ? SOLFEGE_FLAT_JA[pc] : SOLFEGE_SHARP_JA[pc];
}

export interface VexKeyInfo {
  key: string;
  diatonic: string;
  octave: number;
  accidental?: '#' | 'b' | 'n';
}

const SHARP_VEX_MAP: ReadonlyArray<{ diatonic: string; acc?: '#' }> = [
  { diatonic: 'c' },
  { diatonic: 'c', acc: '#' },
  { diatonic: 'd' },
  { diatonic: 'd', acc: '#' },
  { diatonic: 'e' },
  { diatonic: 'f' },
  { diatonic: 'f', acc: '#' },
  { diatonic: 'g' },
  { diatonic: 'g', acc: '#' },
  { diatonic: 'a' },
  { diatonic: 'a', acc: '#' },
  { diatonic: 'b' },
];

const FLAT_VEX_MAP: ReadonlyArray<{ diatonic: string; acc?: 'b' }> = [
  { diatonic: 'c' },
  { diatonic: 'd', acc: 'b' },
  { diatonic: 'd' },
  { diatonic: 'e', acc: 'b' },
  { diatonic: 'e' },
  { diatonic: 'f' },
  { diatonic: 'g', acc: 'b' },
  { diatonic: 'g' },
  { diatonic: 'a', acc: 'b' },
  { diatonic: 'a' },
  { diatonic: 'b', acc: 'b' },
  { diatonic: 'b' },
];

export function midiToVexKey(
  midi: number,
  accidental?: AccidentalType,
  keySignature?: KeySignatureId
): VexKeyInfo {
  const pc = ((midi % 12) + 12) % 12;
  const octave = Math.floor(midi / 12) - 1;

  // Handle 6-accidental enharmonic scale degrees cleanly so key signatures draw zero redundant accidentals
  if (accidental === undefined && keySignature === 'F#' && pc === 5) {
    return {
      key: `e#/${octave}`,
      diatonic: 'e',
      octave,
      accidental: '#',
    };
  }
  if (accidental === undefined && keySignature === 'Ebm' && pc === 11) {
    const cbOctave = octave + 1;
    return {
      key: `cb/${cbOctave}`,
      diatonic: 'c',
      octave: cbOctave,
      accidental: 'b',
    };
  }

  const useFlats =
    accidental === 'flat' ||
    (accidental === undefined && keySignature !== undefined && keyPrefersFlats(keySignature));
  const entry = useFlats ? FLAT_VEX_MAP[pc] : SHARP_VEX_MAP[pc];
  const acc: '#' | 'b' | 'n' | undefined =
    entry.acc ?? (accidental === 'natural' ? 'n' : undefined);
  const key = entry.acc ? `${entry.diatonic}${entry.acc}/${octave}` : `${entry.diatonic}/${octave}`;
  return {
    key,
    diatonic: entry.diatonic,
    octave,
    accidental: acc,
  };
}

let fallbackCounter = 0;

export function generateNoteId(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  fallbackCounter += 1;
  return `note_${Date.now()}_${fallbackCounter}`;
}
