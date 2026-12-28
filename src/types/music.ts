export type PartId = 'melody' | 'leftHand';

export type AccidentalType = 'sharp' | 'flat' | 'natural';

export type KeySignatureId =
  | 'C'
  | 'G'
  | 'D'
  | 'A'
  | 'E'
  | 'B'
  | 'F#'
  | 'F'
  | 'Bb'
  | 'Eb'
  | 'Ab'
  | 'Db'
  | 'Am'
  | 'Em'
  | 'Bm'
  | 'F#m'
  | 'C#m'
  | 'G#m'
  | 'Dm'
  | 'Gm'
  | 'Cm'
  | 'Fm'
  | 'Bbm'
  | 'Ebm';

export interface TimeSignature {
  numerator: number;
  denominator: number;
}

export interface NoteEvent {
  id: string;
  pitch: number;
  /** Internal position in 16th-note ticks from start of song (0-based). */
  startStep: number;
  /** Duration in 16th-note ticks (UI defaults to multiples of 2 = 8th-note steps). */
  durationSteps: number;
  /** MIDI-style velocity 0..127. */
  velocity: number;
  accidental?: AccidentalType;
}

export type LeftHandDifficulty = 1 | 2 | 3 | 4;

export interface ArrangementMeta {
  difficulty: LeftHandDifficulty;
  style: 'standard' | 'ballad' | 'bouncy';
  chordsByMeasure: string[];
  isManuallyEdited: boolean;
  /** Sorted unique 0-based measure indices whose left-hand notes and chord labels are locked. */
  lockedMeasures?: number[];
}

export interface Song {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  tempo: number;
  timeSignature: TimeSignature;
  keySignature: KeySignatureId;
  measureCount: number;
  tracks: {
    melody: NoteEvent[];
    leftHand: NoteEvent[];
  };
  arrangementMeta?: ArrangementMeta;
}

/** 1 = 16th note, 2 = 8th note, 4 = quarter note, 8 = half note, 16 = whole note (in 16th-note ticks). */
export type NoteDurationOption = 1 | 2 | 4 | 8 | 16;
