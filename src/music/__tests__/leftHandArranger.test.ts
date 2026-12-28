import { describe, expect, it } from 'vitest';
import {
  estimateChordSlots,
  generateLeftHandPart,
  getChordCandidatesForSlot,
  revoiceChordSlotInSong,
} from '../leftHandArranger';
import { getTotalTicks } from '../pitchUtils';
import { createEmptySong, createTwinkleSampleSong } from '../sampleSongs';
import { buildGrandStaffScore } from '../scoreBuilder';
import type { LeftHandDifficulty, NoteEvent } from '../../types/music';

function sumTicks(items: Array<{ durationTicks: number }>): number {
  return items.reduce((acc, item) => acc + item.durationTicks, 0);
}

describe('leftHandArranger', () => {
  it('returns empty notes and empty chords when melody is empty', () => {
    const empty = createEmptySong();
    expect(estimateChordSlots(empty)).toEqual([]);

    const result = generateLeftHandPart(empty, { difficulty: 2 });
    expect(result.notes).toEqual([]);
    expect(result.chordsByMeasure).toEqual(Array(empty.measureCount).fill(''));
  });

  it('estimates musical C-major chords on Twinkle sample melody', () => {
    const song = createTwinkleSampleSong();
    const slots = estimateChordSlots(song, 0);

    expect(slots.length).toBeGreaterThan(0);
    expect(slots[0].chordName).toBe('C');
    expect(slots[slots.length - 1].chordName).toBe('C');

    const names = new Set(slots.map((s) => s.chordName));
    expect(names.has('F') || names.has('Dm')).toBe(true);
    expect(names.has('G') || names.has('G7')).toBe(true);
  });

  it('chooses consonant anchor chords instead of forcing clashing C chord', () => {
    const song = createEmptySong();
    // D minor / G major opening on beats 1..4 of bar 1 & 2, resolving to C in bar 3
    song.tracks.melody = [
      { id: '1', pitch: 62, startStep: 0, durationSteps: 4, velocity: 92 }, // D4
      { id: '2', pitch: 65, startStep: 4, durationSteps: 4, velocity: 92 }, // F4
      { id: '3', pitch: 69, startStep: 8, durationSteps: 8, velocity: 92 }, // A4
      { id: '4', pitch: 71, startStep: 16, durationSteps: 4, velocity: 92 }, // B4
      { id: '5', pitch: 67, startStep: 20, durationSteps: 4, velocity: 92 }, // G4
      { id: '6', pitch: 62, startStep: 24, durationSteps: 8, velocity: 92 }, // D4
      { id: '7', pitch: 60, startStep: 32, durationSteps: 16, velocity: 92 }, // C4
    ];

    const slots = estimateChordSlots(song, 0);
    expect(slots[0].tonePcs).toContain(62 % 12); // D must be in chord 0
    expect(slots[0].chordName).not.toBe('C');
    expect(slots[2].tonePcs).toContain(71 % 12); // B must be in chord at bar 2
    expect(slots[2].chordName).not.toBe('C');
    expect(slots[slots.length - 1].chordName).toBe('C');
  });

  it('detects minor key and harmonizes A-minor melodies naturally', () => {
    const song = createEmptySong();
    song.tracks.melody = [
      // Bar 1: A4 - C5 - E5 - A4
      { id: 'a1', pitch: 69, startStep: 0, durationSteps: 4, velocity: 92 },
      { id: 'a2', pitch: 72, startStep: 4, durationSteps: 4, velocity: 92 },
      { id: 'a3', pitch: 76, startStep: 8, durationSteps: 4, velocity: 92 },
      { id: 'a4', pitch: 69, startStep: 12, durationSteps: 4, velocity: 92 },
      // Bar 2: E4 - G#4 - B4 - E4
      { id: 'a5', pitch: 64, startStep: 16, durationSteps: 4, velocity: 92 },
      { id: 'a6', pitch: 68, startStep: 20, durationSteps: 4, velocity: 92 },
      { id: 'a7', pitch: 71, startStep: 24, durationSteps: 4, velocity: 92 },
      { id: 'a8', pitch: 64, startStep: 28, durationSteps: 4, velocity: 92 },
      // Bar 3: A4 whole
      { id: 'a9', pitch: 69, startStep: 32, durationSteps: 16, velocity: 92 },
    ];

    const slots = estimateChordSlots(song, 0);
    expect(slots[0].chordName).toBe('Am');
    expect(slots[slots.length - 1].chordName).toBe('Am');
    // Bar 2 contains E-G#-B -> should pick E or E7
    expect(['E', 'E7']).toContain(slots[2].chordName);
  });

  it('places chord root in lowest bass voice on slot attacks across all difficulties', () => {
    const song = createTwinkleSampleSong();
    const difficulties: LeftHandDifficulty[] = [1, 2, 3, 4];

    for (const difficulty of difficulties) {
      for (let variation = 0; variation < 3; variation++) {
        const result = generateLeftHandPart(song, {
          difficulty,
          variationIndex: variation,
        });
        for (const slot of result.chordSlots) {
          const attackNotes =
            difficulty === 1
              ? result.notes.filter(
                  (n) =>
                    n.startStep <= slot.startStep &&
                    n.startStep + n.durationSteps > slot.startStep
                )
              : result.notes.filter((n) => n.startStep === slot.startStep);
          expect(attackNotes.length).toBeGreaterThan(0);
          const lowestPitch = Math.min(...attackNotes.map((n) => n.pitch));
          expect(lowestPitch % 12).toBe(slot.rootPc);
        }
      }
    }
  });

  it('satisfies pitch range, hand span, collision, and score-builder invariants for all 4 difficulties x 3 variations', () => {
    const baseSong = createTwinkleSampleSong();
    const totalTicks = getTotalTicks(baseSong);
    const difficulties: LeftHandDifficulty[] = [1, 2, 3, 4];

    for (const difficulty of difficulties) {
      for (let variation = 0; variation < 3; variation++) {
        const result = generateLeftHandPart(baseSong, {
          difficulty,
          variationIndex: variation,
        });

        expect(result.notes.length).toBeGreaterThan(0);

        for (const n of result.notes) {
          expect(n.pitch).toBeGreaterThanOrEqual(36);
          expect(n.pitch).toBeLessThanOrEqual(62);
          expect(n.startStep).toBeGreaterThanOrEqual(0);
          expect(n.durationSteps).toBeGreaterThanOrEqual(2);
          expect(n.startStep + n.durationSteps).toBeLessThanOrEqual(totalTicks);

          const overlappingMelody = baseSong.tracks.melody.filter(
            (m) =>
              m.startStep < n.startStep + n.durationSteps &&
              m.startStep + m.durationSteps > n.startStep
          );
          if (overlappingMelody.length > 0) {
            const minMelodyPitch = Math.min(
              ...overlappingMelody.map((m) => m.pitch)
            );
            expect(n.pitch).toBeLessThanOrEqual(minMelodyPitch - 2);
          }
        }

        for (let tick = 0; tick < totalTicks; tick++) {
          const activeAtTick = result.notes.filter(
            (n) => n.startStep <= tick && n.startStep + n.durationSteps > tick
          );
          if (activeAtTick.length > 1) {
            const pitches = activeAtTick.map((n) => n.pitch);
            const span = Math.max(...pitches) - Math.min(...pitches);
            expect(span).toBeLessThanOrEqual(12);
          }
        }

        const arrangedSong = {
          ...baseSong,
          tracks: {
            ...baseSong.tracks,
            leftHand: result.notes,
          },
        };
        const score = buildGrandStaffScore(arrangedSong);
        for (const bar of score) {
          expect(sumTicks(bar.trebleItems)).toBe(16);
          expect(sumTicks(bar.bassItems)).toBe(16);
        }
      }
    }
  });

  it('keeps Lv.1 strictly monophonic at every tick', () => {
    const song = createTwinkleSampleSong();
    const totalTicks = getTotalTicks(song);
    for (let variation = 0; variation < 3; variation++) {
      const result = generateLeftHandPart(song, {
        difficulty: 1,
        variationIndex: variation,
      });
      for (let tick = 0; tick < totalTicks; tick++) {
        const active = result.notes.filter(
          (n) => n.startStep <= tick && n.startStep + n.durationSteps > tick
        );
        expect(active.length).toBeLessThanOrEqual(1);
      }
    }
  });

  it('produces distinct outputs across variations', () => {
    const song = createTwinkleSampleSong();
    const serialize = (notes: NoteEvent[]) =>
      notes
        .map((n) => `${n.startStep}:${n.durationSteps}:${n.pitch}`)
        .sort()
        .join('|');

    const v0 = serialize(
      generateLeftHandPart(song, { difficulty: 3, variationIndex: 0 }).notes
    );
    const v1 = serialize(
      generateLeftHandPart(song, { difficulty: 3, variationIndex: 1 }).notes
    );
    const v2 = serialize(
      generateLeftHandPart(song, { difficulty: 3, variationIndex: 2 }).notes
    );

    expect(v0).not.toBe(v1);
    expect(v1).not.toBe(v2);
    expect(v0).not.toBe(v2);
  });

  it('handles chromatic black-key melodies safely', () => {
    const song = createEmptySong();
    song.tracks.melody = [
      { id: 'm1', pitch: 66, startStep: 0, durationSteps: 8, velocity: 90 }, // F#4
      { id: 'm2', pitch: 70, startStep: 16, durationSteps: 8, velocity: 90 }, // Bb4
      { id: 'm3', pitch: 60, startStep: 32, durationSteps: 16, velocity: 90 }, // C4
    ];

    const result = generateLeftHandPart(song, { difficulty: 3, variationIndex: 0 });
    expect(result.notes.length).toBeGreaterThan(0);
    expect(result.chordsByMeasure[0]).not.toBe('');
    expect(result.chordsByMeasure[1]).not.toBe('');
    expect(result.chordsByMeasure[2]).not.toBe('');
    expect(result.chordsByMeasure[3]).toBe('');
  });

  it('keeps standard C4-C5 accompaniment centered in warm bass staff register (>= G2)', () => {
    const song = createEmptySong();
    song.measureCount = 5;
    song.tracks.melody = [
      // Bar 1 (C): E4 G4 C5 E4
      { id: 'r1', pitch: 64, startStep: 0, durationSteps: 4, velocity: 92 },
      { id: 'r2', pitch: 67, startStep: 4, durationSteps: 4, velocity: 92 },
      { id: 'r3', pitch: 72, startStep: 8, durationSteps: 4, velocity: 92 },
      { id: 'r4', pitch: 64, startStep: 12, durationSteps: 4, velocity: 92 },
      // Bar 2 (Am): A4 C5 E5 A4
      { id: 'r5', pitch: 69, startStep: 16, durationSteps: 4, velocity: 92 },
      { id: 'r6', pitch: 72, startStep: 20, durationSteps: 4, velocity: 92 },
      { id: 'r7', pitch: 76, startStep: 24, durationSteps: 4, velocity: 92 },
      { id: 'r8', pitch: 69, startStep: 28, durationSteps: 4, velocity: 92 },
      // Bar 3 (F): F4 A4 C5 A4
      { id: 'r9', pitch: 65, startStep: 32, durationSteps: 4, velocity: 92 },
      { id: 'r10', pitch: 69, startStep: 36, durationSteps: 4, velocity: 92 },
      { id: 'r11', pitch: 72, startStep: 40, durationSteps: 4, velocity: 92 },
      { id: 'r12', pitch: 69, startStep: 44, durationSteps: 4, velocity: 92 },
      // Bar 4 (G): G4 B4 D5 B4
      { id: 'r13', pitch: 67, startStep: 48, durationSteps: 4, velocity: 92 },
      { id: 'r14', pitch: 71, startStep: 52, durationSteps: 4, velocity: 92 },
      { id: 'r15', pitch: 74, startStep: 56, durationSteps: 4, velocity: 92 },
      { id: 'r16', pitch: 71, startStep: 60, durationSteps: 4, velocity: 92 },
      // Bar 5 (C): C4
      { id: 'r17', pitch: 60, startStep: 64, durationSteps: 16, velocity: 92 },
    ];

    const difficulties: LeftHandDifficulty[] = [1, 2, 3, 4];
    for (const difficulty of difficulties) {
      for (let variation = 0; variation < 3; variation++) {
        const result = generateLeftHandPart(song, {
          difficulty,
          variationIndex: variation,
        });
        expect(result.notes.length).toBeGreaterThan(0);

        const minPitch = Math.min(...result.notes.map((n) => n.pitch));
        const avgPitch =
          result.notes.reduce((sum, n) => sum + n.pitch, 0) / result.notes.length;
        expect(minPitch).toBeGreaterThanOrEqual(43); // >= G2
        expect(avgPitch).toBeGreaterThanOrEqual(48); // >= C3 average

        // Bar 3 (F chord, ticks 32..48): should voice F3 (53), not muddy F2 (41)
        const bar3Bass = result.notes.filter(
          (n) => n.startStep >= 32 && n.startStep < 48
        );
        expect(Math.min(...bar3Bass.map((n) => n.pitch))).toBe(53);

        // Bar 1 (C chord, ticks 0..16): even Lv.4 starts on C3 (48), not C2 (36)
        const bar1Bass = result.notes.filter((n) => n.startStep === 0);
        expect(Math.min(...bar1Bass.map((n) => n.pitch))).toBe(48);
      }
    }
  });

  it('harmonizes newly added sharp/flat keys and 64-measure long songs cleanly', () => {
    // E major (E G# B / C#m / B)
    const eSong = createEmptySong();
    eSong.keySignature = 'E';
    eSong.tracks.melody = [
      { id: 'e1', pitch: 64, startStep: 0, durationSteps: 8, velocity: 90 }, // E4
      { id: 'e2', pitch: 68, startStep: 8, durationSteps: 8, velocity: 90 }, // G#4
      { id: 'e3', pitch: 61, startStep: 16, durationSteps: 8, velocity: 90 }, // C#4
      { id: 'e4', pitch: 66, startStep: 32, durationSteps: 8, velocity: 90 }, // F#4
      { id: 'e5', pitch: 64, startStep: 48, durationSteps: 16, velocity: 90 }, // E4
    ];
    const eRes = generateLeftHandPart(eSong, { difficulty: 2 });
    expect(eRes.chordSlots[0].chordName).toBe('E');
    expect(['C#m', 'A', 'F#m']).toContain(eRes.chordSlots[2].chordName);
    expect(eRes.chordSlots[eRes.chordSlots.length - 1].chordName).toBe('E');

    // Eb major (Eb G Bb / Ab / Bb) -> uses flat spelling
    const ebSong = createEmptySong();
    ebSong.keySignature = 'Eb';
    ebSong.tracks.melody = [
      { id: 'b1', pitch: 63, startStep: 0, durationSteps: 8, velocity: 90 }, // Eb4
      { id: 'b2', pitch: 67, startStep: 8, durationSteps: 8, velocity: 90 }, // G4
      { id: 'b3', pitch: 68, startStep: 16, durationSteps: 16, velocity: 90 }, // Ab4
      { id: 'b4', pitch: 62, startStep: 32, durationSteps: 16, velocity: 90 }, // D4
      { id: 'b5', pitch: 63, startStep: 48, durationSteps: 16, velocity: 90 }, // Eb4
    ];
    const ebRes = generateLeftHandPart(ebSong, { difficulty: 2 });
    expect(ebRes.chordSlots[0].chordName).toBe('Eb');
    expect(['Ab', 'Fm']).toContain(ebRes.chordSlots[2].chordName);
    expect(['Bb', 'Bb7', 'Gm']).toContain(ebRes.chordSlots[4].chordName);

    // Cm minor (C Eb G / Ab / G)
    const cmSong = createEmptySong();
    cmSong.keySignature = 'Cm';
    cmSong.tracks.melody = [
      { id: 'c1', pitch: 60, startStep: 0, durationSteps: 8, velocity: 90 }, // C4
      { id: 'c2', pitch: 63, startStep: 8, durationSteps: 8, velocity: 90 }, // Eb4
      { id: 'c3', pitch: 68, startStep: 16, durationSteps: 16, velocity: 90 }, // Ab4
      { id: 'c4', pitch: 62, startStep: 32, durationSteps: 16, velocity: 90 }, // D4
      { id: 'c5', pitch: 60, startStep: 48, durationSteps: 16, velocity: 90 }, // C4
    ];
    const cmRes = generateLeftHandPart(cmSong, { difficulty: 3 });
    expect(cmRes.chordSlots[0].chordName).toBe('Cm');
    expect(cmRes.chordSlots[cmRes.chordSlots.length - 1].chordName).toBe('Cm');

    // 64-measure long song performance & coverage
    const longSong = createEmptySong();
    longSong.measureCount = 64;
    longSong.tracks.melody = Array.from({ length: 64 }, (_, m) => ({
      id: `lm-${m}`,
      pitch: m % 2 === 0 ? 64 : 67,
      startStep: m * 16,
      durationSteps: 16,
      velocity: 90,
    }));
    const longRes = generateLeftHandPart(longSong, { difficulty: 3 });
    expect(longRes.chordsByMeasure).toHaveLength(64);
    expect(longRes.chordsByMeasure.every((c) => c.length > 0)).toBe(true);
    expect(longRes.notes.length).toBeGreaterThan(200);
  });

  it('classifies chord candidates into selected/recommended/other tiers and re-voices only the target measure', () => {
    const song = createEmptySong();
    song.measureCount = 4;
    song.tracks.melody = [
      // M1: C4 E4 G4 C5
      { id: 'n1', pitch: 60, startStep: 0, durationSteps: 4, velocity: 92 },
      { id: 'n2', pitch: 64, startStep: 4, durationSteps: 4, velocity: 92 },
      { id: 'n3', pitch: 67, startStep: 8, durationSteps: 4, velocity: 92 },
      { id: 'n4', pitch: 72, startStep: 12, durationSteps: 4, velocity: 92 },
      // M2: F4 A4 C5 A4 (compatible with F and Dm!)
      { id: 'n5', pitch: 65, startStep: 16, durationSteps: 4, velocity: 92 },
      { id: 'n6', pitch: 69, startStep: 20, durationSteps: 4, velocity: 92 },
      { id: 'n7', pitch: 72, startStep: 24, durationSteps: 4, velocity: 92 },
      { id: 'n8', pitch: 69, startStep: 28, durationSteps: 4, velocity: 92 },
      // M3: G4 B4 D5
      { id: 'n9', pitch: 67, startStep: 32, durationSteps: 4, velocity: 92 },
      { id: 'n10', pitch: 71, startStep: 36, durationSteps: 4, velocity: 92 },
      { id: 'n11', pitch: 74, startStep: 40, durationSteps: 8, velocity: 92 },
    ];

    const arranged = generateLeftHandPart(song, { difficulty: 2 });
    const arrangedSong = {
      ...song,
      tracks: { ...song.tracks, leftHand: arranged.notes },
      arrangementMeta: {
        difficulty: 2 as const,
        style: arranged.style,
        chordsByMeasure: arranged.chordsByMeasure,
        isManuallyEdited: false,
      },
    };

    // Measure 1 (idx 1) has F4-A4-C5 -> chosen chord is F
    expect(arranged.chordsByMeasure[1]).toBe('F');
    const candidates = getChordCandidatesForSlot(arrangedSong, 1, 'full', 'F', 0);

    const byName = new Map(candidates.map((c) => [c.chordName, c]));
    expect(byName.get('F')?.tier).toBe('selected');
    expect(byName.get('Dm')?.tier).toBe('recommended');
    // C chord clashes against F4 anchor -> must stay 'other'
    expect(byName.get('C')?.tier).toBe('other');

    // Re-voice M2 to Dm -> M1 left-hand notes stay untouched, M2 switches to D root
    const m1Before = arrangedSong.tracks.leftHand.filter((n) => n.startStep < 16);
    const revoiced = revoiceChordSlotInSong(arrangedSong, {
      measureIndex: 1,
      scope: 'full',
      chordName: 'Dm',
      difficulty: 2,
      variationIndex: 0,
    });
    expect(revoiced).not.toBeNull();
    expect(revoiced!.chordsByMeasure[0]).toBe(arranged.chordsByMeasure[0]);
    expect(revoiced!.chordsByMeasure[1]).toBe('Dm');
    expect(revoiced!.nextScope).toBe('full');
    expect(revoiced!.previewPitches.length).toBeGreaterThan(0);

    const m1After = revoiced!.notes.filter((n) => n.startStep < 16);
    expect(m1After).toEqual(m1Before);

    const m2After = revoiced!.notes.filter((n) => n.startStep >= 16 && n.startStep < 32);
    expect(m2After.length).toBeGreaterThan(0);
    expect(Math.min(...m2After.map((n) => n.pitch)) % 12).toBe(2); // D root in bass

    // Split bar collapse check: "C / G" -> pick "C" on second half collapses cleanly to "C"
    const splitSong = {
      ...arrangedSong,
      arrangementMeta: {
        ...arrangedSong.arrangementMeta,
        chordsByMeasure: ['C / G', 'F', 'G', ''],
      },
    };
    const collapsed = revoiceChordSlotInSong(splitSong, {
      measureIndex: 0,
      scope: 'second',
      chordName: 'C',
    });
    expect(collapsed?.chordsByMeasure[0]).toBe('C');
    expect(collapsed?.nextScope).toBe('full');
  });

  it('preserves locked measures (notes, IDs, and chord labels including split bars) on regeneration', () => {
    const song = createEmptySong();
    song.measureCount = 4;
    song.tracks.melody = [
      // M1: C5
      { id: 'm1', pitch: 72, startStep: 0, durationSteps: 16, velocity: 92 },
      // M2: E4 G4 F4 A4
      { id: 'm2a', pitch: 64, startStep: 16, durationSteps: 8, velocity: 92 },
      { id: 'm2b', pitch: 65, startStep: 24, durationSteps: 8, velocity: 92 },
    ];

    const customM0Note = {
      id: 'locked-lh-0',
      pitch: 48,
      startStep: 0,
      durationSteps: 16,
      velocity: 88,
    };
    const customM1Note = {
      id: 'locked-lh-1',
      pitch: 55,
      startStep: 24,
      durationSteps: 8,
      velocity: 80,
    };

    const withLocked: typeof song = {
      ...song,
      tracks: {
        melody: [
          ...song.tracks.melody,
          // Extend melody into M3 & M4
          { id: 'm3', pitch: 67, startStep: 32, durationSteps: 16, velocity: 92 },
          { id: 'm4', pitch: 72, startStep: 48, durationSteps: 16, velocity: 92 },
        ],
        leftHand: [customM0Note, customM1Note],
      },
      arrangementMeta: {
        difficulty: 2,
        style: 'standard',
        chordsByMeasure: ['Am', 'C / G', '', ''],
        isManuallyEdited: true,
        lockedMeasures: [0, 1],
      },
    };

    // Re-generate at a different difficulty (Lv.4) and variation (2)
    const regen = generateLeftHandPart(withLocked, {
      difficulty: 4,
      variationIndex: 2,
      lockedMeasures: [0, 1],
    });

    // Locked chords preserved verbatim (including split bar "C / G")
    expect(regen.chordsByMeasure[0]).toBe('Am');
    expect(regen.chordsByMeasure[1]).toBe('C / G');
    // Unlocked M3 & M4 generated fresh chords
    expect(regen.chordsByMeasure[2].length).toBeGreaterThan(0);
    expect(regen.chordsByMeasure[3].length).toBeGreaterThan(0);

    // Locked notes preserved verbatim (same IDs, pitches, durations, velocities)
    const m0After = regen.notes.filter((n) => n.startStep < 16);
    const m1After = regen.notes.filter((n) => n.startStep >= 16 && n.startStep < 32);
    expect(m0After).toEqual([customM0Note]);
    expect(m1After).toEqual([customM1Note]);

    // Unlocked M3 & M4 received newly synthesized notes
    const m3After = regen.notes.filter((n) => n.startStep >= 32 && n.startStep < 48);
    const m4After = regen.notes.filter((n) => n.startStep >= 48 && n.startStep < 64);
    expect(m3After.length).toBeGreaterThan(0);
    expect(m4After.length).toBeGreaterThan(0);
  });
});
