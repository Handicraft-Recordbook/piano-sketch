import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptySong } from '../../music/sampleSongs';
import { AudioEngine } from '../AudioEngine';

function createFakeAudioParam(initial = 0) {
  return {
    value: initial,
    cancelScheduledValues: () => {},
    setValueAtTime: () => {},
    linearRampToValueAtTime: () => {},
    exponentialRampToValueAtTime: () => {},
  };
}

class FakeAudioContext {
  public currentTime = 0;
  public state: AudioContextState = 'running';
  public destination = {};

  public resume(): Promise<void> {
    this.state = 'running';
    return Promise.resolve();
  }

  public close(): Promise<void> {
    this.state = 'closed';
    return Promise.resolve();
  }

  public createDynamicsCompressor() {
    return {
      threshold: createFakeAudioParam(-14),
      knee: createFakeAudioParam(18),
      ratio: createFakeAudioParam(4),
      attack: createFakeAudioParam(0.003),
      release: createFakeAudioParam(0.15),
      connect: () => {},
      disconnect: () => {},
    };
  }

  public createGain() {
    return {
      gain: createFakeAudioParam(1),
      connect: () => {},
      disconnect: () => {},
    };
  }

  public createBiquadFilter() {
    return {
      type: 'lowpass',
      Q: createFakeAudioParam(0.7),
      frequency: createFakeAudioParam(1000),
      connect: () => {},
      disconnect: () => {},
    };
  }

  public createOscillator() {
    return {
      type: 'sine',
      frequency: createFakeAudioParam(440),
      connect: () => {},
      start: () => {},
      stop: () => {},
    };
  }

  public createBuffer() {
    return {};
  }

  public createBufferSource() {
    return {
      buffer: null,
      connect: () => {},
      start: () => {},
    };
  }
}

describe('AudioEngine return-to-start playback behavior', () => {
  let activeCtx: FakeAudioContext | null = null;
  let engine: AudioEngine | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
    activeCtx = null;

    class TrackedAudioContext extends FakeAudioContext {
      constructor() {
        super();
        activeCtx = this;
      }
    }

    vi.stubGlobal('window', {
      AudioContext: TrackedAudioContext,
      setInterval: globalThis.setInterval.bind(globalThis),
      clearInterval: globalThis.clearInterval.bind(globalThis),
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    });

    const song = createEmptySong();
    song.tempo = 120; // 8 ticks per second -> 0.125s per tick
    song.measureCount = 4; // 64 ticks total
    song.tracks.melody = [
      { id: 'n1', pitch: 60, startStep: 0, durationSteps: 16, velocity: 90 },
      { id: 'n2', pitch: 64, startStep: 32, durationSteps: 16, velocity: 90 }, // ends at tick 48
    ];
    engine = new AudioEngine(song);
  });

  afterEach(() => {
    engine?.dispose();
    engine = null;
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('stopToPlayStart returns to the position where playback started', async () => {
    engine!.seek(32);
    await engine!.play();
    expect(activeCtx).not.toBeNull();

    // Advance 1.03s -> ~8 ticks past step 32 (now around step 40)
    activeCtx!.currentTime = 1.03;
    expect(engine!.getCurrentStep()).toBeCloseTo(40, 2);

    engine!.stopToPlayStart();
    expect(engine!.getIsPlaying()).toBe(false);
    expect(engine!.getCurrentStep()).toBe(32);
  });

  it('returns to the play start position when playback finishes naturally', async () => {
    engine!.seek(32);
    await engine!.play();

    // Song playback end is tick 48 -> 16 ticks = 2.0s after anchor (+0.03s)
    activeCtx!.currentTime = 2.5;
    vi.advanceTimersByTime(2600);

    expect(engine!.getIsPlaying()).toBe(false);
    expect(engine!.getCurrentStep()).toBe(32);
  });

  it('pause keeps the current advanced step in place (for drag scrubbing)', async () => {
    engine!.seek(32);
    await engine!.play();

    activeCtx!.currentTime = 1.03;
    engine!.pause();

    expect(engine!.getIsPlaying()).toBe(false);
    expect(engine!.getCurrentStep()).toBeCloseTo(40, 2);
  });

  it('stop explicitly rewinds to step 0', async () => {
    engine!.seek(32);
    await engine!.play();
    activeCtx!.currentTime = 1.03;

    engine!.stop();
    expect(engine!.getIsPlaying()).toBe(false);
    expect(engine!.getCurrentStep()).toBe(0);
  });

  it('loop wraps back to play start step instead of 0', async () => {
    engine!.setLoop(true);
    engine!.seek(32);
    await engine!.play();

    // Playback end is tick 48 (loop span 16 ticks = 2.0s from startStep 32)
    // At t = 2.53s (elapsed = 2.5s = 20 ticks past anchor), position wraps to 32 + 4 = 36
    activeCtx!.currentTime = 2.53;
    expect(engine!.getCurrentStep()).toBeCloseTo(36, 2);
  });
});
