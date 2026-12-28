import { describe, expect, it } from 'vitest';
import { Flow } from 'vexflow';
import {
  KEY_SIGNATURE_OPTIONS,
  MELODY_RANGE,
  getDefaultAccidentalForKey,
  getPlaybackEndTicks,
  getTicksPerMeasure,
  isBlackKey,
  keyPrefersFlats,
  midiToFrequency,
  midiToNoteName,
  midiToSolfegeJa,
  midiToVexKey,
} from '../pitchUtils';
import { buildPartMeasureItems } from '../scoreBuilder';
import { createEmptySong } from '../sampleSongs';

describe('pitchUtils', () => {
  it('computes ticks per measure for standard time signatures', () => {
    expect(getTicksPerMeasure({ numerator: 4, denominator: 4 })).toBe(16);
    expect(getTicksPerMeasure({ numerator: 3, denominator: 4 })).toBe(12);
    expect(getTicksPerMeasure({ numerator: 6, denominator: 8 })).toBe(12);
  });

  it('identifies black keys accurately', () => {
    expect(isBlackKey(60)).toBe(false); // C4
    expect(isBlackKey(61)).toBe(true); // C#4
    expect(isBlackKey(64)).toBe(false); // E4
    expect(isBlackKey(65)).toBe(false); // F4
    expect(isBlackKey(66)).toBe(true); // F#4
    expect(isBlackKey(70)).toBe(true); // A#4
  });

  it('formats note names and Japanese solfege', () => {
    expect(midiToNoteName(60)).toBe('C4');
    expect(midiToNoteName(61)).toBe('C#4');
    expect(midiToNoteName(61, 'flat')).toBe('Db4');

    expect(midiToSolfegeJa(60)).toBe('ド');
    expect(midiToSolfegeJa(61)).toBe('ド♯');
    expect(midiToSolfegeJa(61, 'flat')).toBe('レ♭');
    expect(midiToSolfegeJa(67)).toBe('ソ');
  });

  it('converts MIDI pitches to VexFlow key descriptors', () => {
    expect(midiToVexKey(60)).toEqual({
      key: 'c/4',
      diatonic: 'c',
      octave: 4,
      accidental: undefined,
    });
    expect(midiToVexKey(61)).toEqual({
      key: 'c#/4',
      diatonic: 'c',
      octave: 4,
      accidental: '#',
    });
    expect(midiToVexKey(61, 'flat')).toEqual({
      key: 'db/4',
      diatonic: 'd',
      octave: 4,
      accidental: 'b',
    });
  });

  it('computes A4 = 440Hz', () => {
    expect(midiToFrequency(69)).toBeCloseTo(440, 5);
    expect(midiToFrequency(60)).toBeCloseTo(261.6256, 3);
  });

  it('extends melody range up to C7 (MIDI 96)', () => {
    expect(MELODY_RANGE.max).toBe(96);
    expect(midiToVexKey(96)).toEqual({
      key: 'c/7',
      diatonic: 'c',
      octave: 7,
      accidental: undefined,
    });
    expect(midiToNoteName(96)).toBe('C7');
    expect(midiToSolfegeJa(96)).toBe('ド');
    expect(midiToFrequency(96)).toBeCloseTo(2093.0045, 3);
  });

  it('provides key signature accidental helpers and flat-key spelling', () => {
    expect(getDefaultAccidentalForKey('f', 'G')).toBe('#');
    expect(getDefaultAccidentalForKey('f', 'D')).toBe('#');
    expect(getDefaultAccidentalForKey('c', 'D')).toBe('#');
    expect(getDefaultAccidentalForKey('b', 'F')).toBe('b');
    expect(getDefaultAccidentalForKey('e', 'Bb')).toBe('b');
    expect(getDefaultAccidentalForKey('c', 'C')).toBe('n');

    expect(keyPrefersFlats('F')).toBe(true);
    expect(keyPrefersFlats('Bb')).toBe(true);
    expect(keyPrefersFlats('Dm')).toBe(true);
    expect(keyPrefersFlats('G')).toBe(false);

    expect(midiToVexKey(70, undefined, 'F')).toEqual({
      key: 'bb/4',
      diatonic: 'b',
      octave: 4,
      accidental: 'b',
    });
  });

  it('computes playback end ticks up to the last entered note across both tracks', () => {
    const song = createEmptySong();
    // Empty song falls back to total ticks (8 * 16 = 128)
    expect(getPlaybackEndTicks(song)).toBe(128);

    // Melody only (2 quarter notes in bar 1 -> ends at tick 8)
    song.tracks.melody = [
      { id: 'm1', pitch: 60, startStep: 0, durationSteps: 4, velocity: 90 },
      { id: 'm2', pitch: 64, startStep: 4, durationSteps: 4, velocity: 90 },
    ];
    expect(getPlaybackEndTicks(song)).toBe(8);

    // Left hand extends further (bar 2 beat 1..2 -> tick 24)
    song.tracks.leftHand = [
      { id: 'l1', pitch: 48, startStep: 16, durationSteps: 8, velocity: 70 },
    ];
    expect(getPlaybackEndTicks(song)).toBe(24);

    // Clamps to totalTicks even if a note somehow exceeds song bounds
    song.tracks.melody.push({
      id: 'm3',
      pitch: 67,
      startStep: 120,
      durationSteps: 16,
      velocity: 90,
    });
    expect(getPlaybackEndTicks(song)).toBe(128);
  });

  it('supports all 24 major and minor keys with VexFlow and clean 6-accidental spelling', () => {
    const majors = KEY_SIGNATURE_OPTIONS.filter((o) => o.mode === 'major');
    const minors = KEY_SIGNATURE_OPTIONS.filter((o) => o.mode === 'minor');
    expect(KEY_SIGNATURE_OPTIONS).toHaveLength(24);
    expect(majors).toHaveLength(12);
    expect(minors).toHaveLength(12);

    for (const opt of KEY_SIGNATURE_OPTIONS) {
      expect(Flow.hasKeySignature(opt.id)).toBe(true);
      expect(Flow.keySignature(opt.id)).toBeDefined();
    }

    // F# major E# (MIDI 65) and Ebm minor Cb (MIDI 59) map to native diatonic slots
    expect(midiToVexKey(65, undefined, 'F#')).toEqual({
      key: 'e#/4',
      diatonic: 'e',
      octave: 4,
      accidental: '#',
    });
    expect(midiToVexKey(59, undefined, 'Ebm')).toEqual({
      key: 'cb/4',
      diatonic: 'c',
      octave: 4,
      accidental: 'b',
    });

    // Diatonic F# major notes draw zero redundant accidentals
    const fSharpScale = [66, 68, 70, 71, 73, 75, 77, 78].map((pitch, idx) => ({
      id: `fs-${idx}`,
      pitch,
      startStep: idx * 2,
      durationSteps: 2,
      velocity: 90,
    }));
    const fsBar = buildPartMeasureItems(fSharpScale, 0, 16, 'F#');
    expect(fsBar.every((item) => item.displayAccidentals[0] === null)).toBe(true);

    // Diatonic Eb minor notes (natural minor: Eb F Gb Ab Bb Cb Db Eb) draw zero redundant accidentals
    const ebmScale = [63, 65, 66, 68, 70, 71, 73, 75].map((pitch, idx) => ({
      id: `ebm-${idx}`,
      pitch,
      startStep: idx * 2,
      durationSteps: 2,
      velocity: 90,
    }));
    const ebmBar = buildPartMeasureItems(ebmScale, 0, 16, 'Ebm');
    expect(ebmBar.every((item) => item.displayAccidentals[0] === null)).toBe(true);
  });
});
