import { TICKS_PER_BEAT, getKeySignatureOption } from './pitchUtils';
import type { KeySignatureId, NoteEvent, Song } from '../types/music';

/** Standard MIDI ticks per quarter note (PPQ). */
export const MIDI_PPQ = 480;

/** One PianoSketch 16th-note step = 120 MIDI ticks at 480 PPQ. */
const MIDI_TICKS_PER_STEP = MIDI_PPQ / TICKS_PER_BEAT;

const utf8Encoder = new TextEncoder();

function writeUint16BE(target: number[], value: number): void {
  const v = value & 0xffff;
  target.push((v >>> 8) & 0xff, v & 0xff);
}

function writeUint32BE(target: number[], value: number): void {
  const v = value >>> 0;
  target.push(
    (v >>> 24) & 0xff,
    (v >>> 16) & 0xff,
    (v >>> 8) & 0xff,
    v & 0xff
  );
}

function writeAscii(target: number[], text: string): void {
  for (let i = 0; i < text.length; i += 1) {
    target.push(text.charCodeAt(i) & 0x7f);
  }
}

/**
 * Encodes a non-negative integer into a MIDI Variable-Length Quantity (VLQ).
 */
export function encodeVariableLengthQuantity(value: number): number[] {
  let n = Math.max(0, Math.round(value));
  const bytes = [n & 0x7f];
  n >>>= 7;
  while (n > 0) {
    bytes.push((n & 0x7f) | 0x80);
    n >>>= 7;
  }
  bytes.reverse();
  return bytes;
}

/**
 * Converts a PianoSketch key signature into SMF Key Signature meta values.
 * `sf`: -7..+7 (negative = flats, positive = sharps), `mi`: 0 = major, 1 = minor.
 */
export function keySignatureToMidiMeta(keySignature: KeySignatureId): {
  sf: number;
  mi: number;
} {
  const option = getKeySignatureOption(keySignature);
  const count = Object.keys(option.accidentals).length;
  const sf = option.prefersFlats ? -count : count;
  const mi = option.mode === 'minor' ? 1 : 0;
  return { sf, mi };
}

/**
 * Sanitizes a song title into a safe `.mid` filename.
 */
export function buildMidiFilename(title: string): string {
  const cleaned = title
    .trim()
    .replace(/[/\\:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ');
  const base = cleaned || 'piano-sketch';
  if (/\.mid$/i.test(base)) {
    return base;
  }
  return `${base}.mid`;
}

function buildMetaEvent(type: number, data: number[]): number[] {
  return [
    0x00, // delta time 0
    0xff,
    type & 0xff,
    ...encodeVariableLengthQuantity(data.length),
    ...data,
  ];
}

function buildTrackChunk(trackData: number[]): number[] {
  const chunk: number[] = [];
  writeAscii(chunk, 'MTrk');
  writeUint32BE(chunk, trackData.length);
  chunk.push(...trackData);
  return chunk;
}

interface NormalizedMidiNote {
  pitch: number;
  startTick: number;
  endTick: number;
  velocity: number;
}

function normalizeTrackNotes(notes: NoteEvent[]): NormalizedMidiNote[] {
  const byPitch = new Map<number, NormalizedMidiNote[]>();

  for (const note of notes) {
    const pitch = Math.max(0, Math.min(127, Math.round(note.pitch)));
    const velocity = Math.max(1, Math.min(127, Math.round(note.velocity || 90)));
    const startTick = Math.max(
      0,
      Math.round(note.startStep * MIDI_TICKS_PER_STEP)
    );
    const durationTicks = Math.max(
      MIDI_TICKS_PER_STEP / 4,
      Math.round(Math.max(1, note.durationSteps) * MIDI_TICKS_PER_STEP)
    );
    const item: NormalizedMidiNote = {
      pitch,
      startTick,
      endTick: startTick + durationTicks,
      velocity,
    };

    const list = byPitch.get(pitch);
    if (list) {
      list.push(item);
    } else {
      byPitch.set(pitch, [item]);
    }
  }

  const resolved: NormalizedMidiNote[] = [];
  for (const group of byPitch.values()) {
    group.sort((a, b) => a.startTick - b.startTick || a.endTick - b.endTick);
    for (let i = 0; i < group.length; i += 1) {
      const current = group[i];
      const next = group[i + 1];
      const endTick =
        next && current.endTick > next.startTick
          ? next.startTick
          : current.endTick;
      if (endTick > current.startTick) {
        resolved.push({
          pitch: current.pitch,
          startTick: current.startTick,
          endTick,
          velocity: current.velocity,
        });
      }
    }
  }

  return resolved;
}

function buildConductorTrack(song: Song): number[] {
  const data: number[] = [];

  // Track Name (song title)
  const titleBytes = Array.from(
    utf8Encoder.encode(song.title.trim() || 'PianoSketch')
  );
  data.push(...buildMetaEvent(0x03, titleBytes));

  // Time Signature: numerator, log2(denominator), MIDI clocks per click, 32nd notes per quarter
  const num = Math.max(1, Math.min(32, Math.round(song.timeSignature.numerator)));
  const denom = Math.max(1, Math.round(song.timeSignature.denominator));
  const denomPow = Math.max(0, Math.round(Math.log2(denom)));
  data.push(...buildMetaEvent(0x58, [num, denomPow, 24, 8]));

  // Key Signature
  const { sf, mi } = keySignatureToMidiMeta(song.keySignature);
  data.push(...buildMetaEvent(0x59, [sf & 0xff, mi & 0xff]));

  // Tempo (microseconds per quarter note)
  const safeTempo = Math.max(20, Math.min(300, Math.round(song.tempo || 100)));
  const mpqn = Math.round(60_000_000 / safeTempo);
  data.push(
    ...buildMetaEvent(0x51, [
      (mpqn >>> 16) & 0xff,
      (mpqn >>> 8) & 0xff,
      mpqn & 0xff,
    ])
  );

  // End of Track
  data.push(...buildMetaEvent(0x2f, []));
  return buildTrackChunk(data);
}

function buildNoteTrack(
  trackName: string,
  channel: number,
  notes: NoteEvent[]
): number[] {
  const ch = channel & 0x0f;
  const data: number[] = [];

  // Track Name
  data.push(...buildMetaEvent(0x03, Array.from(utf8Encoder.encode(trackName))));

  // Program Change: Acoustic Grand Piano (0)
  data.push(0x00, 0xc0 | ch, 0x00);

  interface RawMidiEvent {
    tick: number;
    /** 0 = Note Off before Note On at identical ticks */
    order: number;
    bytes: number[];
  }

  const events: RawMidiEvent[] = [];
  for (const note of normalizeTrackNotes(notes)) {
    events.push({
      tick: note.startTick,
      order: 1,
      bytes: [0x90 | ch, note.pitch, note.velocity],
    });
    events.push({
      tick: note.endTick,
      order: 0,
      bytes: [0x80 | ch, note.pitch, 0x00],
    });
  }

  events.sort(
    (a, b) =>
      a.tick - b.tick || a.order - b.order || a.bytes[1] - b.bytes[1]
  );

  let prevTick = 0;
  for (const ev of events) {
    const delta = Math.max(0, ev.tick - prevTick);
    data.push(...encodeVariableLengthQuantity(delta), ...ev.bytes);
    prevTick = ev.tick;
  }

  // End of Track
  data.push(...buildMetaEvent(0x2f, []));
  return buildTrackChunk(data);
}

/**
 * Exports a PianoSketch song to Standard MIDI File (SMF Format 1) bytes.
 */
export function exportSongToMidiBytes(song: Song): Uint8Array<ArrayBuffer> {
  const includeLeftHand = song.tracks.leftHand.length > 0;
  const trackCount = includeLeftHand ? 3 : 2;

  const bytes: number[] = [];

  // Header chunk: MThd, length=6, format=1, ntrks, division=480 PPQ
  writeAscii(bytes, 'MThd');
  writeUint32BE(bytes, 6);
  writeUint16BE(bytes, 1);
  writeUint16BE(bytes, trackCount);
  writeUint16BE(bytes, MIDI_PPQ);

  // Track 0: Conductor / Meta
  bytes.push(...buildConductorTrack(song));

  // Track 1: Right Hand (Melody) on Channel 0
  bytes.push(...buildNoteTrack('Right Hand (Melody)', 0, song.tracks.melody));

  // Track 2: Left Hand (Accompaniment) on Channel 1 (when present)
  if (includeLeftHand) {
    bytes.push(
      ...buildNoteTrack('Left Hand (Accompaniment)', 1, song.tracks.leftHand)
    );
  }

  const buffer = new ArrayBuffer(bytes.length);
  const view = new Uint8Array(buffer);
  view.set(bytes);
  return view;
}

/**
 * Triggers a browser download of the given song as a `.mid` file.
 * Delays revoking the Object URL for iPad Safari compatibility.
 */
export function downloadSongAsMidi(song: Song): {
  filename: string;
  byteLength: number;
} {
  const midiBytes = exportSongToMidiBytes(song);
  const filename = buildMidiFilename(song.title);
  const blob = new Blob([midiBytes], { type: 'audio/midi' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1500);

  return { filename, byteLength: midiBytes.byteLength };
}
