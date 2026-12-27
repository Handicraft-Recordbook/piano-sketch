import { describe, expect, it } from 'vitest';
import type { Song } from '../../types/music';
import {
  MIDI_PPQ,
  buildMidiFilename,
  encodeVariableLengthQuantity,
  exportSongToMidiBytes,
  keySignatureToMidiMeta,
} from '../midiExport';

function readUint16BE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] << 8) | bytes[offset + 1];
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) >>> 0) +
    (bytes[offset + 1] << 16) +
    (bytes[offset + 2] << 8) +
    bytes[offset + 3]
  );
}

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  return String.fromCharCode(...bytes.slice(offset, offset + length));
}

function parseTrackChunks(bytes: Uint8Array): Uint8Array[] {
  const chunks: Uint8Array[] = [];
  let offset = 14; // skip MThd (8 + 6)
  while (offset < bytes.length) {
    expect(readAscii(bytes, offset, 4)).toBe('MTrk');
    const len = readUint32BE(bytes, offset + 4);
    expect(offset + 8 + len).toBeLessThanOrEqual(bytes.length);
    chunks.push(bytes.slice(offset + 8, offset + 8 + len));
    offset += 8 + len;
  }
  expect(offset).toBe(bytes.length);
  return chunks;
}

function decodeVLQ(
  bytes: Uint8Array,
  startOffset: number
): { value: number; nextOffset: number } {
  let value = 0;
  let offset = startOffset;
  while (offset < bytes.length) {
    const b = bytes[offset];
    offset += 1;
    value = (value << 7) | (b & 0x7f);
    if ((b & 0x80) === 0) break;
  }
  return { value, nextOffset: offset };
}

function extractNoteEvents(track: Uint8Array): Array<{
  tick: number;
  status: number;
  pitch: number;
  velocity: number;
}> {
  const out: Array<{
    tick: number;
    status: number;
    pitch: number;
    velocity: number;
  }> = [];
  let offset = 0;
  let tick = 0;

  while (offset < track.length) {
    const delta = decodeVLQ(track, offset);
    tick += delta.value;
    offset = delta.nextOffset;

    const status = track[offset];
    offset += 1;

    if (status === 0xff) {
      offset += 1; // meta type
      const len = decodeVLQ(track, offset);
      offset = len.nextOffset + len.value;
    } else if ((status & 0xf0) === 0xc0 || (status & 0xf0) === 0xd0) {
      offset += 1;
    } else if ((status & 0xf0) === 0x80 || (status & 0xf0) === 0x90) {
      out.push({
        tick,
        status,
        pitch: track[offset],
        velocity: track[offset + 1],
      });
      offset += 2;
    } else {
      offset += 2;
    }
  }

  return out;
}

function makeSong(overrides: Partial<Song> = {}): Song {
  return {
    id: 'test-song',
    title: 'テスト曲',
    createdAt: '2026-12-27T00:00:00.000Z',
    updatedAt: '2026-12-27T00:00:00.000Z',
    tempo: 120,
    timeSignature: { numerator: 4, denominator: 4 },
    keySignature: 'C',
    measureCount: 8,
    tracks: {
      melody: [],
      leftHand: [],
    },
    ...overrides,
  };
}

describe('midiExport', () => {
  it('encodes MIDI Variable-Length Quantities across boundary values', () => {
    expect(encodeVariableLengthQuantity(0)).toEqual([0x00]);
    expect(encodeVariableLengthQuantity(127)).toEqual([0x7f]);
    expect(encodeVariableLengthQuantity(128)).toEqual([0x81, 0x00]);
    expect(encodeVariableLengthQuantity(16383)).toEqual([0xff, 0x7f]);
    expect(encodeVariableLengthQuantity(16384)).toEqual([0x81, 0x80, 0x00]);
    // Measure 64 (1024 steps * 120 ticks = 122880)
    expect(encodeVariableLengthQuantity(122880)).toEqual([0x87, 0xc0, 0x00]);
  });

  it('maps key signatures to SMF meta sf/mi values accurately', () => {
    expect(keySignatureToMidiMeta('C')).toEqual({ sf: 0, mi: 0 });
    expect(keySignatureToMidiMeta('G')).toEqual({ sf: 1, mi: 0 });
    expect(keySignatureToMidiMeta('F#')).toEqual({ sf: 6, mi: 0 });
    expect(keySignatureToMidiMeta('F')).toEqual({ sf: -1, mi: 0 });
    expect(keySignatureToMidiMeta('Db')).toEqual({ sf: -5, mi: 0 });
    expect(keySignatureToMidiMeta('Am')).toEqual({ sf: 0, mi: 1 });
    expect(keySignatureToMidiMeta('Em')).toEqual({ sf: 1, mi: 1 });
    expect(keySignatureToMidiMeta('Ebm')).toEqual({ sf: -6, mi: 1 });
  });

  it('sanitizes filenames safely and avoids double .mid extensions', () => {
    expect(buildMidiFilename('春のメロディ')).toBe('春のメロディ.mid');
    expect(buildMidiFilename('A/B:C*D?E')).toBe('A_B_C_D_E.mid');
    expect(buildMidiFilename('   ')).toBe('piano-sketch.mid');
    expect(buildMidiFilename('song.mid')).toBe('song.mid');
    expect(buildMidiFilename('SONG.MID')).toBe('SONG.MID');
  });

  it('exports valid SMF Format 1 with 2 tracks for melody-only and exact meta events', () => {
    const song = makeSong({
      tempo: 120,
      keySignature: 'G',
      tracks: {
        melody: [
          { id: 'n1', pitch: 60, startStep: 0, durationSteps: 4, velocity: 96 },
          { id: 'n2', pitch: 64, startStep: 4, durationSteps: 4, velocity: 90 },
        ],
        leftHand: [],
      },
    });

    const bytes = exportSongToMidiBytes(song);
    expect(readAscii(bytes, 0, 4)).toBe('MThd');
    expect(readUint32BE(bytes, 4)).toBe(6);
    expect(readUint16BE(bytes, 8)).toBe(1); // Format 1
    expect(readUint16BE(bytes, 10)).toBe(2); // Conductor + Melody
    expect(readUint16BE(bytes, 12)).toBe(MIDI_PPQ);

    const tracks = parseTrackChunks(bytes);
    expect(tracks).toHaveLength(2);

    // Check Conductor meta bytes: 4/4 (ff 58 04 04 02 18 08), G major (ff 59 02 01 00), BPM 120 = 500000 (0x07a120)
    const conductorHex = Array.from(tracks[0])
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    expect(conductorHex).toContain('ff580404021808');
    expect(conductorHex).toContain('ff59020100');
    expect(conductorHex).toContain('ff510307a120');

    // Check Melody ticks (1 step = 120 ticks, 4 steps = 480 ticks)
    const melodyEvents = extractNoteEvents(tracks[1]);
    expect(melodyEvents).toEqual([
      { tick: 0, status: 0x90, pitch: 60, velocity: 96 },
      { tick: 480, status: 0x80, pitch: 60, velocity: 0 },
      { tick: 480, status: 0x90, pitch: 64, velocity: 90 },
      { tick: 960, status: 0x80, pitch: 64, velocity: 0 },
    ]);
  });

  it('includes Track 2 for left hand on channel 1 and clamps same-pitch overlaps', () => {
    const song = makeSong({
      keySignature: 'F',
      tracks: {
        melody: [
          { id: 'm1', pitch: 60, startStep: 0, durationSteps: 8, velocity: 100 },
          { id: 'm2', pitch: 60, startStep: 4, durationSteps: 4, velocity: 90 },
        ],
        leftHand: [
          { id: 'l1', pitch: 48, startStep: 0, durationSteps: 16, velocity: 78 },
        ],
      },
    });

    const bytes = exportSongToMidiBytes(song);
    expect(readUint16BE(bytes, 10)).toBe(3); // Conductor + Melody + Left Hand
    const tracks = parseTrackChunks(bytes);
    expect(tracks).toHaveLength(3);

    // Key signature F major (sf = -1 = 0xff, mi = 0)
    const conductorHex = Array.from(tracks[0])
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    expect(conductorHex).toContain('ff5902ff00');

    // Overlapping C4 notes clamped cleanly with Note Off before next Note On at tick 480
    expect(extractNoteEvents(tracks[1])).toEqual([
      { tick: 0, status: 0x90, pitch: 60, velocity: 100 },
      { tick: 480, status: 0x80, pitch: 60, velocity: 0 },
      { tick: 480, status: 0x90, pitch: 60, velocity: 90 },
      { tick: 960, status: 0x80, pitch: 60, velocity: 0 },
    ]);

    // Left hand uses channel 1 (0x91 / 0x81)
    expect(extractNoteEvents(tracks[2])).toEqual([
      { tick: 0, status: 0x91, pitch: 48, velocity: 78 },
      { tick: 1920, status: 0x81, pitch: 48, velocity: 0 },
    ]);
  });
});
