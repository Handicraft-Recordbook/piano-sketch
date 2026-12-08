import { generateNoteId } from './pitchUtils';
import type { NoteEvent, Song } from '../types/music';

function note(
  pitch: number,
  startStep: number,
  durationSteps: number,
  velocity = 92
): NoteEvent {
  return {
    id: generateNoteId(),
    pitch,
    startStep,
    durationSteps,
    velocity,
  };
}

export function createEmptySong(title = '無題の曲'): Song {
  const now = new Date().toISOString();
  return {
    id: generateNoteId(),
    title,
    createdAt: now,
    updatedAt: now,
    tempo: 100,
    timeSignature: { numerator: 4, denominator: 4 },
    keySignature: 'C',
    measureCount: 8,
    tracks: {
      melody: [],
      leftHand: [],
    },
  };
}

/**
 * 8-measure beginner piano sample ("きらきら星") in C major, 4/4.
 * Melody sits in C4..A4; left hand uses simple beginner root/fifth/triad-style notes in C3..G3.
 */
export function createTwinkleSampleSong(): Song {
  const now = new Date().toISOString();

  // 1 measure = 16 ticks (1 beat = 4 ticks)
  const melody: NoteEvent[] = [
    // Measure 1: C4 C4 G4 G4
    note(60, 0, 4),
    note(60, 4, 4),
    note(67, 8, 4),
    note(67, 12, 4),
    // Measure 2: A4 A4 G4 (half)
    note(69, 16, 4),
    note(69, 20, 4),
    note(67, 24, 8),
    // Measure 3: F4 F4 E4 E4
    note(65, 32, 4),
    note(65, 36, 4),
    note(64, 40, 4),
    note(64, 44, 4),
    // Measure 4: D4 D4 C4 (half)
    note(62, 48, 4),
    note(62, 52, 4),
    note(60, 56, 8),
    // Measure 5: G4 G4 F4 F4
    note(67, 64, 4),
    note(67, 68, 4),
    note(65, 72, 4),
    note(65, 76, 4),
    // Measure 6: E4 E4 D4 (half)
    note(64, 80, 4),
    note(64, 84, 4),
    note(62, 88, 8),
    // Measure 7: G4 G4 F4 F4
    note(67, 96, 4),
    note(67, 100, 4),
    note(65, 104, 4),
    note(65, 108, 4),
    // Measure 8: E4 E4 D4 (half) -> wait, classic Twinkle ends on C4 in m8 if 12 bars,
    // so let's end cleanly on C4 in Measure 8 for an 8-bar complete phrasing:
    // Let's make m7 = C4 C4 G4 G4 -> A4 A4 G4? Better: standard 8-bar A-B cadence!
    // m5: G4 G4 F4 F4 | m6: E4 E4 D4 - | m7: C4 D4 E4 F4 -> G4? No, classic refrain:
    // Let's make m7: F4 F4 E4 E4 | m8: D4 D4 C4 - (Wait: m3-4 repeated is classic, or m7-8 = C4 C4 G4 G4 | A4 G4 C5 -? No, keep faithful!)
    // Actually standard Twinkle is 12 bars (A B A). With 8 bars (A B A' or A B):
    // Let's adjust m7-m8 to resolve nicely on C4!
  ];

  // Replace m7-m8 cleanly so the 8-bar loop feels naturally resolved on C
  melody.splice(
    melody.length - 4,
    4,
    // Measure 7: G4 G4 F4 E4
    note(67, 96, 4),
    note(67, 100, 4),
    note(65, 104, 4),
    note(64, 108, 4),
    // Measure 8: D4 D4 C4 (half)
    note(62, 112, 4),
    note(62, 116, 4),
    note(60, 120, 8)
  );

  const leftHand: NoteEvent[] = [
    // Measure 1: C3 (half) G3 (half)
    note(48, 0, 8, 78),
    note(55, 8, 8, 74),
    // Measure 2: F3 (half) C3 (half)
    note(53, 16, 8, 78),
    note(48, 24, 8, 74),
    // Measure 3: F3 (half) C3 (half)
    note(53, 32, 8, 78),
    note(48, 40, 8, 74),
    // Measure 4: G2 (half) C3 (half)
    note(43, 48, 8, 78),
    note(48, 56, 8, 76),
    // Measure 5: C3 (half) F3 (half)
    note(48, 64, 8, 78),
    note(53, 72, 8, 74),
    // Measure 6: C3 (half) G2 (half)
    note(48, 80, 8, 78),
    note(43, 88, 8, 74),
    // Measure 7: E3 (half) F3 (quarter) C3 (quarter)
    note(52, 96, 8, 76),
    note(53, 104, 4, 74),
    note(48, 108, 4, 74),
    // Measure 8: G2 (half) C3+G3 (half)
    note(43, 112, 8, 78),
    note(48, 120, 8, 78),
    note(55, 120, 8, 74),
  ];

  return {
    id: generateNoteId(),
    title: 'きらきら星（サンプル）',
    createdAt: now,
    updatedAt: now,
    tempo: 100,
    timeSignature: { numerator: 4, denominator: 4 },
    keySignature: 'C',
    measureCount: 8,
    tracks: {
      melody,
      leftHand,
    },
  };
}
