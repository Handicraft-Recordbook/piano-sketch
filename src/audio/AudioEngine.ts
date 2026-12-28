import { SplendidGrandPiano } from 'smplr';
import {
  TICKS_PER_BEAT,
  getPlaybackEndTicks,
  getTicksPerMeasure,
  getTotalTicks,
  midiToFrequency,
} from '../music/pitchUtils';
import type { NoteEvent, PartId, Song } from '../types/music';

const LOOKAHEAD_MS = 25;
const SCHEDULE_AHEAD_SEC = 0.12;

export interface AudioEngineCallbacks {
  onPlayStateChange?: (isPlaying: boolean) => void;
  onSampledReadyChange?: (ready: boolean) => void;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterCompressor: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private melodyGain: GainNode | null = null;
  private leftHandGain: GainNode | null = null;
  private metronomeGain: GainNode | null = null;

  private grandPiano: SplendidGrandPiano | null = null;
  private sampledPianoReady = false;
  private sampledLoadAttempted = false;
  private sampledLoadFailedOffline = false;

  private song: Song;
  private callbacks: AudioEngineCallbacks;

  private melodyEnabled = true;
  private leftHandEnabled = true;
  private metronomeEnabled = false;

  private isPlaying = false;
  private isLooping = false;
  private pausedStep = 0;
  private lastPlayStartStep = 0;
  private activePlaybackEndTicks = 0;

  private playAnchorAudioTime = 0;
  private playAnchorStep = 0;
  private nextScheduleStep = 0;
  private schedulerTimerId: number | null = null;
  private autoStopTimerId: number | null = null;

  constructor(initialSong: Song, callbacks: AudioEngineCallbacks = {}) {
    this.song = initialSong;
    this.callbacks = callbacks;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      const ctx = new AudioCtx();
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 18;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.003;
      compressor.release.value = 0.15;

      const master = ctx.createGain();
      master.gain.value = 0.85;

      const melody = ctx.createGain();
      melody.gain.value = this.melodyEnabled ? 1 : 0;

      const leftHand = ctx.createGain();
      leftHand.gain.value = this.leftHandEnabled ? 1 : 0;

      const metronome = ctx.createGain();
      metronome.gain.value = this.metronomeEnabled ? 1 : 0;

      melody.connect(master);
      leftHand.connect(master);
      metronome.connect(master);
      master.connect(compressor);
      compressor.connect(ctx.destination);

      this.ctx = ctx;
      this.masterCompressor = compressor;
      this.masterGain = master;
      this.melodyGain = melody;
      this.leftHandGain = leftHand;
      this.metronomeGain = metronome;
    }

    return this.ctx;
  }

  /**
   * Unlocks Web Audio on iPad Safari / iOS via user gesture + 1-sample silent buffer.
   */
  public async unlock(): Promise<void> {
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // Ignore resume failure if called outside user gesture
      }
    }

    try {
      const buffer = ctx.createBuffer(1, 1, 22050);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start(0);
    } catch {
      // Ignore silent unlock failure
    }

    this.maybeStartSampledPianoLoad(ctx);
  }

  private maybeStartSampledPianoLoad(ctx: AudioContext): void {
    if (this.sampledLoadAttempted || !this.masterGain) return;
    const isOffline =
      typeof navigator !== 'undefined' && navigator.onLine === false;
    const hasServiceWorkerController =
      typeof navigator !== 'undefined' &&
      'serviceWorker' in navigator &&
      Boolean(navigator.serviceWorker.controller);
    if (
      isOffline &&
      (!hasServiceWorkerController || this.sampledLoadFailedOffline)
    ) {
      return;
    }
    if (!isOffline) {
      this.sampledLoadFailedOffline = false;
    }
    this.sampledLoadAttempted = true;

    const handleLoadFailure = () => {
      // Offline / CDN unreachable: keep built-in synth seamlessly
      this.sampledPianoReady = false;
      this.grandPiano = null;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        this.sampledLoadFailedOffline = true;
        this.sampledLoadAttempted = false;
      }
    };

    try {
      const piano = new SplendidGrandPiano(ctx, {
        destination: this.masterGain,
        volume: 95,
        decayTime: 0.45,
        notesToLoad: {
          // One velocity layer sampled every major third across C2..C7 for fast iPad startup
          notes: [36, 40, 44, 48, 52, 56, 60, 64, 68, 72, 76, 80, 84, 89, 92, 96],
          velocityRange: [65, 105],
        },
      });
      this.grandPiano = piano;
      piano.load
        .then(() => {
          const loadedCount = Object.keys(piano.buffers ?? {}).length;
          if (loadedCount > 0) {
            this.sampledPianoReady = true;
            this.sampledLoadFailedOffline = false;
            this.callbacks.onSampledReadyChange?.(true);
          } else {
            handleLoadFailure();
          }
        })
        .catch(() => {
          handleLoadFailure();
        });
    } catch {
      handleLoadFailure();
    }
  }

  public isSampledReady(): boolean {
    return this.sampledPianoReady;
  }

  public getIsPlaying(): boolean {
    return this.isPlaying;
  }

  private getActiveEndTicks(startStep?: number): number {
    const endTicks = getPlaybackEndTicks(this.song);
    const totalTicks = getTotalTicks(this.song);
    if (startStep !== undefined && startStep >= endTicks) {
      return totalTicks;
    }
    return endTicks;
  }

  public updateSong(nextSong: Song): void {
    const prevTempo = this.song.tempo;
    this.song = nextSong;
    if (this.isPlaying) {
      this.activePlaybackEndTicks = this.getActiveEndTicks(this.playAnchorStep);
    }
    if (this.grandPiano) {
      try {
        if (nextSong.tracks.melody.length === 0) {
          this.grandPiano.stop({ stopId: 'melody' });
        }
        if (nextSong.tracks.leftHand.length === 0) {
          this.grandPiano.stop({ stopId: 'leftHand' });
        }
      } catch {
        // ignore
      }
    }
    if (this.isPlaying && prevTempo !== nextSong.tempo) {
      this.reanchorTempo(prevTempo, nextSong.tempo);
    }
  }

  public setTempo(newTempo: number): void {
    const clamped = Math.max(40, Math.min(180, Math.round(newTempo)));
    const prevTempo = this.song.tempo;
    if (prevTempo === clamped) return;
    this.song = { ...this.song, tempo: clamped };
    if (this.isPlaying) {
      this.reanchorTempo(prevTempo, clamped);
    }
  }

  private reanchorTempo(prevTempo: number, newTempo: number): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const prevSecPerStep = 60 / (prevTempo * TICKS_PER_BEAT);
    const elapsed = Math.max(0, now - this.playAnchorAudioTime);
    const stepAtNow = this.playAnchorStep + elapsed / prevSecPerStep;

    this.playAnchorAudioTime = now;
    this.playAnchorStep = stepAtNow;

    // Reschedule auto-stop if not looping
    if (!this.isLooping) {
      this.clearAutoStopTimer();
      const endTicks = this.activePlaybackEndTicks || this.getActiveEndTicks(stepAtNow);
      const remainingSteps = Math.max(0, endTicks - stepAtNow);
      const newSecPerStep = 60 / (newTempo * TICKS_PER_BEAT);
      const remainingMs = remainingSteps * newSecPerStep * 1000 + 80;
      this.autoStopTimerId = window.setTimeout(() => {
        if (this.isPlaying && !this.isLooping) {
          this.finishPlaybackNaturally();
        }
      }, remainingMs);
    }
  }

  public setLoop(enabled: boolean): void {
    this.isLooping = enabled;
    if (enabled) {
      this.clearAutoStopTimer();
    }
  }

  public setMelodyEnabled(enabled: boolean): void {
    this.melodyEnabled = enabled;
    this.rampGain(this.melodyGain, enabled ? 1 : 0);
    if (!enabled && this.grandPiano) {
      try {
        this.grandPiano.stop({ stopId: 'melody' });
      } catch {
        // ignore
      }
    }
  }

  public setLeftHandEnabled(enabled: boolean): void {
    this.leftHandEnabled = enabled;
    this.rampGain(this.leftHandGain, enabled ? 1 : 0);
    if (!enabled && this.grandPiano) {
      try {
        this.grandPiano.stop({ stopId: 'leftHand' });
      } catch {
        // ignore
      }
    }
  }

  public setMetronomeEnabled(enabled: boolean): void {
    this.metronomeEnabled = enabled;
    this.rampGain(this.metronomeGain, enabled ? 1 : 0);
  }

  private rampGain(gainNode: GainNode | null, target: number): void {
    if (!gainNode || !this.ctx) return;
    const now = this.ctx.currentTime;
    gainNode.gain.cancelScheduledValues(now);
    gainNode.gain.setValueAtTime(gainNode.gain.value, now);
    gainNode.gain.linearRampToValueAtTime(target, now + 0.015);
  }

  public async play(
    fromStep?: number,
    options?: { leadInSteps?: number }
  ): Promise<void> {
    await this.unlock();
    const ctx = this.ensureContext();
    if (!ctx) return;

    const totalTicks = getTotalTicks(this.song);
    if (totalTicks <= 0) return;

    const playbackEnd = getPlaybackEndTicks(this.song);
    const startStep =
      fromStep !== undefined
        ? Math.max(0, Math.min(totalTicks - 0.001, fromStep))
        : this.pausedStep >= playbackEnd
          ? 0
          : this.pausedStep;

    const leadIn =
      startStep === 0 && (options?.leadInSteps ?? 0) > 0
        ? Math.round(options!.leadInSteps!)
        : 0;

    this.stopInternal(false);

    this.isPlaying = true;
    this.lastPlayStartStep = startStep;
    this.pausedStep = startStep;
    this.activePlaybackEndTicks = this.getActiveEndTicks(startStep);
    this.playAnchorAudioTime = ctx.currentTime + 0.03;
    this.playAnchorStep = startStep - leadIn;
    this.nextScheduleStep = Math.ceil(startStep - leadIn);

    this.callbacks.onPlayStateChange?.(true);
    this.schedulerTick();
    this.schedulerTimerId = window.setInterval(() => {
      this.schedulerTick();
    }, LOOKAHEAD_MS);
  }

  public pause(): void {
    if (!this.isPlaying) return;
    this.pausedStep = Math.max(0, this.getCurrentStep());
    this.stopInternal(true);
  }

  public stopToPlayStart(): void {
    const totalTicks = getTotalTicks(this.song);
    this.pausedStep = Math.max(0, Math.min(totalTicks, this.lastPlayStartStep));
    this.stopInternal(true);
  }

  public stop(): void {
    this.pausedStep = 0;
    this.lastPlayStartStep = 0;
    this.stopInternal(true);
  }

  public seek(step: number): void {
    const totalTicks = getTotalTicks(this.song);
    const clamped = Math.max(0, Math.min(totalTicks, step));
    this.pausedStep = clamped;
    this.lastPlayStartStep = clamped;
    if (this.isPlaying) {
      void this.play(clamped);
    }
  }

  public getCurrentStep(): number {
    if (!this.isPlaying || !this.ctx) {
      return this.pausedStep;
    }
    const secondsPerStep = 60 / (this.song.tempo * TICKS_PER_BEAT);
    const elapsed = this.ctx.currentTime - this.playAnchorAudioTime;
    if (elapsed <= 0) {
      return this.playAnchorStep;
    }
    const step = this.playAnchorStep + elapsed / secondsPerStep;
    if (step < 0) {
      return step;
    }
    const endTicks = this.activePlaybackEndTicks || getPlaybackEndTicks(this.song);
    if (this.isLooping && endTicks > 0) {
      const loopStart =
        this.lastPlayStartStep >= 0 && this.lastPlayStartStep < endTicks
          ? this.lastPlayStartStep
          : 0;
      if (step < loopStart) {
        return step;
      }
      const loopSpan = Math.max(1, endTicks - loopStart);
      return loopStart + (((step - loopStart) % loopSpan) + loopSpan) % loopSpan;
    }
    return Math.max(0, Math.min(endTicks, step));
  }

  public async previewNote(
    midi: number,
    part: PartId,
    durationSec = 0.35
  ): Promise<void> {
    await this.unlock();
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + 0.005;
    if (this.sampledPianoReady && this.grandPiano) {
      try {
        this.grandPiano.start({
          note: midi,
          time: now,
          duration: durationSec,
          velocity: 92,
          stopId: `preview-${part}`,
        });
        return;
      } catch {
        // Fall back to synth
      }
    }

    const dest =
      part === 'melody' ? this.melodyGain ?? this.masterGain : this.leftHandGain ?? this.masterGain;
    if (!dest) return;
    // Preview should always be audible even if the part playback toggle is muted
    this.playSynthPianoNote(midi, now, durationSec, 92, this.masterGain ?? dest);
  }

  private stopInternal(notify: boolean): void {
    if (this.schedulerTimerId !== null) {
      window.clearInterval(this.schedulerTimerId);
      this.schedulerTimerId = null;
    }
    this.clearAutoStopTimer();

    if (this.grandPiano) {
      try {
        this.grandPiano.stop({ stopId: 'melody' });
        this.grandPiano.stop({ stopId: 'leftHand' });
      } catch {
        // Ignore stop errors
      }
    }

    const wasPlaying = this.isPlaying;
    this.isPlaying = false;
    if (notify && wasPlaying) {
      this.callbacks.onPlayStateChange?.(false);
    }
  }

  private finishPlaybackNaturally(): void {
    if (this.schedulerTimerId !== null) {
      window.clearInterval(this.schedulerTimerId);
      this.schedulerTimerId = null;
    }
    this.clearAutoStopTimer();
    const wasPlaying = this.isPlaying;
    this.isPlaying = false;
    this.pausedStep = Math.max(
      0,
      Math.min(getTotalTicks(this.song), this.lastPlayStartStep)
    );
    if (wasPlaying) {
      this.callbacks.onPlayStateChange?.(false);
    }
  }

  private clearAutoStopTimer(): void {
    if (this.autoStopTimerId !== null) {
      window.clearTimeout(this.autoStopTimerId);
      this.autoStopTimerId = null;
    }
  }

  private schedulerTick(): void {
    if (!this.isPlaying || !this.ctx) return;

    const secondsPerStep = 60 / (this.song.tempo * TICKS_PER_BEAT);
    const endTicks = this.activePlaybackEndTicks || getPlaybackEndTicks(this.song);
    const ticksPerMeasure = getTicksPerMeasure(this.song.timeSignature);
    if (endTicks <= 0) return;

    const lookaheadAudioTime = this.ctx.currentTime + SCHEDULE_AHEAD_SEC;
    const lookaheadStep =
      this.playAnchorStep +
      (lookaheadAudioTime - this.playAnchorAudioTime) / secondsPerStep;

    while (this.nextScheduleStep <= lookaheadStep) {
      if (this.nextScheduleStep >= endTicks) {
        const endAudioTime =
          this.playAnchorAudioTime +
          (endTicks - this.playAnchorStep) * secondsPerStep;

        if (this.isLooping) {
          const loopStart =
            this.lastPlayStartStep >= 0 && this.lastPlayStartStep < endTicks
              ? this.lastPlayStartStep
              : 0;
          this.playAnchorAudioTime = endAudioTime;
          this.playAnchorStep = loopStart;
          this.nextScheduleStep = Math.ceil(loopStart);
          continue;
        } else {
          const delayMs = Math.max(
            0,
            (endAudioTime - this.ctx.currentTime) * 1000 + 40
          );
          if (this.autoStopTimerId === null) {
            this.autoStopTimerId = window.setTimeout(() => {
              if (this.isPlaying && !this.isLooping) {
                this.finishPlaybackNaturally();
              }
            }, delayMs);
          }
          break;
        }
      }

      const step = this.nextScheduleStep;
      const eventTime =
        this.playAnchorAudioTime + (step - this.playAnchorStep) * secondsPerStep;

      this.scheduleStepEvents(step, eventTime, secondsPerStep, ticksPerMeasure);
      this.nextScheduleStep += 1;
    }
  }

  private scheduleStepEvents(
    step: number,
    eventTime: number,
    secondsPerStep: number,
    ticksPerMeasure: number
  ): void {
    if (step >= 0) {
      const melodyNotes = this.song.tracks.melody;
      for (let i = 0; i < melodyNotes.length; i++) {
        const n = melodyNotes[i];
        if (n.startStep === step) {
          this.triggerNote(n, 'melody', eventTime, n.durationSteps * secondsPerStep);
        }
      }

      const leftNotes = this.song.tracks.leftHand;
      for (let i = 0; i < leftNotes.length; i++) {
        const n = leftNotes[i];
        if (n.startStep === step) {
          this.triggerNote(n, 'leftHand', eventTime, n.durationSteps * secondsPerStep);
        }
      }
    }

    if (((step % TICKS_PER_BEAT) + TICKS_PER_BEAT) % TICKS_PER_BEAT === 0) {
      const isDownbeat =
        ((step % ticksPerMeasure) + ticksPerMeasure) % ticksPerMeasure === 0;
      this.playMetronomeClick(eventTime, isDownbeat);
    }
  }

  private triggerNote(
    note: NoteEvent,
    part: PartId,
    startTime: number,
    durationSec: number
  ): void {
    const enabled = part === 'melody' ? this.melodyEnabled : this.leftHandEnabled;
    const clampedDur = Math.max(0.08, durationSec);

    if (this.sampledPianoReady && this.grandPiano) {
      if (!enabled) return;
      try {
        this.grandPiano.start({
          note: note.pitch,
          time: startTime,
          duration: clampedDur,
          velocity: note.velocity,
          stopId: part,
        });
        return;
      } catch {
        // Fallback to synth
      }
    }

    const targetGain = part === 'melody' ? this.melodyGain : this.leftHandGain;
    if (!targetGain) return;
    this.playSynthPianoNote(note.pitch, startTime, clampedDur, note.velocity, targetGain);
  }

  private playSynthPianoNote(
    midi: number,
    startTime: number,
    durationSec: number,
    velocity: number,
    destination: AudioNode
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const freq = midiToFrequency(midi);
    const velScale = Math.max(0.15, Math.min(1, velocity / 127));
    const peakGain = (midi < 55 ? 0.24 : 0.2) * velScale;

    const voiceGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 0.7;

    const startCutoff = Math.min(6800, freq * 7.5);
    const sustainCutoff = Math.max(550, freq * 2.1);
    filter.frequency.setValueAtTime(startCutoff, startTime);
    filter.frequency.exponentialRampToValueAtTime(
      sustainCutoff,
      startTime + Math.min(0.45, durationSec + 0.1)
    );

    const osc1 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(freq, startTime);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2, startTime);

    const osc3 = ctx.createOscillator();
    osc3.type = 'sine';
    osc3.frequency.setValueAtTime(freq * 3, startTime);

    const g1 = ctx.createGain();
    g1.gain.value = 0.76;
    const g2 = ctx.createGain();
    g2.gain.value = 0.24;
    const g3 = ctx.createGain();
    g3.gain.value = 0.08;

    const releaseSec = 0.09;
    const naturalDecayEnd = startTime + durationSec;
    const stopTime = naturalDecayEnd + releaseSec + 0.02;

    voiceGain.gain.setValueAtTime(0.0001, startTime);
    voiceGain.gain.linearRampToValueAtTime(peakGain, startTime + 0.005);
    // Natural piano string decay while held
    const heldGain = Math.max(peakGain * 0.28, peakGain * Math.pow(0.55, durationSec));
    voiceGain.gain.exponentialRampToValueAtTime(
      heldGain,
      Math.max(startTime + 0.03, naturalDecayEnd)
    );
    voiceGain.gain.exponentialRampToValueAtTime(0.0001, naturalDecayEnd + releaseSec);

    osc1.connect(g1);
    osc2.connect(g2);
    osc3.connect(g3);
    g1.connect(filter);
    g2.connect(filter);
    g3.connect(filter);
    filter.connect(voiceGain);
    voiceGain.connect(destination);

    osc1.start(startTime);
    osc2.start(startTime);
    osc3.start(startTime);

    osc1.stop(stopTime);
    osc2.stop(stopTime);
    osc3.stop(stopTime);
  }

  private playMetronomeClick(startTime: number, isDownbeat: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.metronomeGain) return;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isDownbeat ? 1320 : 880, startTime);

    const peak = isDownbeat ? 0.35 : 0.22;
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peak, startTime + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.035);

    osc.connect(gain);
    gain.connect(this.metronomeGain);

    osc.start(startTime);
    osc.stop(startTime + 0.045);
  }

  public dispose(): void {
    this.stopInternal(false);
    this.masterCompressor?.disconnect();
    this.masterGain?.disconnect();
    this.melodyGain?.disconnect();
    this.leftHandGain?.disconnect();
    this.metronomeGain?.disconnect();
    if (this.ctx && this.ctx.state !== 'closed') {
      void this.ctx.close();
    }
    this.ctx = null;
  }
}
