import React, {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  TICKS_PER_BEAT,
  getKeySignatureOption,
  getTicksPerMeasure,
  getTotalTicks,
} from '../music/pitchUtils';
import {
  computeDragScrollStep,
  computeKeyboardLayout,
  computeSongKeyboardRange,
  formatGameNoteLabel,
  projectHighwayPoint,
  type FallSpeedPreset,
  type GameNoteItem,
  type KeyboardRangeMode,
  type NoteLabelMode,
} from '../music/rhythmGame';
import type { PartId, Song } from '../types/music';

export interface RhythmGameViewHandle {
  setPlayheadStep: (step: number | null, isPlaying?: boolean) => void;
}

interface RhythmGameViewProps {
  song: Song;
  isPlaying: boolean;
  melodyEnabled: boolean;
  leftHandEnabled: boolean;
  fallSpeed: FallSpeedPreset;
  rangeMode: KeyboardRangeMode;
  labelMode: NoteLabelMode;
  onPlayKey: (pitch: number, part: PartId) => void;
  onSeekStep: (step: number) => void;
  onPausePlayback: () => void;
  onResumeFromStep: (step: number) => void;
}

interface HitBurst {
  x: number;
  color: string;
  createdAt: number;
  durationMs: number;
}

interface HighwayDragState {
  pointerId: number;
  startClientY: number;
  startStep: number;
  wasPlaying: boolean;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number
): void {
  const r = Math.max(0, Math.min(radius, w * 0.4, h * 0.4));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export const RhythmGameView = React.forwardRef<
  RhythmGameViewHandle,
  RhythmGameViewProps
>(function RhythmGameView(
  {
    song,
    isPlaying,
    melodyEnabled,
    leftHandEnabled,
    fallSpeed,
    rangeMode,
    labelMode,
    onPlayKey,
    onSeekStep,
    onPausePlayback,
    onResumeFromStep,
  },
  ref
) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const highwayRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const scrubTrackRef = useRef<HTMLDivElement | null>(null);
  const progressFillRef = useRef<HTMLDivElement | null>(null);
  const measureReadoutRef = useRef<HTMLSpanElement | null>(null);
  const countdownRef = useRef<HTMLDivElement | null>(null);

  const keyGlowMapRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const keyBaseStateRef = useRef<
    Map<number, 'none' | 'melody' | 'leftHand' | 'both'>
  >(new Map());
  const manualPressedCountRef = useRef<Map<number, number>>(new Map());
  const activePointersRef = useRef<Map<number, number>>(new Map());
  const scrubPointerIdRef = useRef<number | null>(null);
  const highwayDragRef = useRef<HighwayDragState | null>(null);

  const currentStepRef = useRef<number>(0);
  const isPlayingRef = useRef<boolean>(isPlaying);
  isPlayingRef.current = isPlaying;

  const hitBurstsRef = useRef<HitBurst[]>([]);
  const burstRafRef = useRef<number | null>(null);

  const [canvasWidth, setCanvasWidth] = useState<number>(1024);
  const [highwayHeight, setHighwayHeight] = useState<number>(580);
  const highwayHeightRef = useRef<number>(highwayHeight);
  highwayHeightRef.current = highwayHeight;

  const songRef = useRef<Song>(song);
  songRef.current = song;
  const melodyEnabledRef = useRef<boolean>(melodyEnabled);
  melodyEnabledRef.current = melodyEnabled;
  const leftHandEnabledRef = useRef<boolean>(leftHandEnabled);
  leftHandEnabledRef.current = leftHandEnabled;
  const fallSpeedRef = useRef<FallSpeedPreset>(fallSpeed);
  fallSpeedRef.current = fallSpeed;
  const labelModeRef = useRef<NoteLabelMode>(labelMode);
  labelModeRef.current = labelMode;

  const ticksPerMeasure = useMemo(
    () => getTicksPerMeasure(song.timeSignature),
    [song.timeSignature]
  );
  const totalTicks = useMemo(() => getTotalTicks(song), [song]);
  const keyOption = useMemo(
    () => getKeySignatureOption(song.keySignature),
    [song.keySignature]
  );

  const keyRange = useMemo(
    () => computeSongKeyboardRange(song, rangeMode),
    [song, rangeMode]
  );

  const layout = useMemo(
    () => computeKeyboardLayout(keyRange.min, keyRange.max, canvasWidth),
    [keyRange.min, keyRange.max, canvasWidth]
  );
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  const whiteKeys = useMemo(
    () => layout.keys.filter((k) => !k.isBlack),
    [layout]
  );
  const blackKeys = useMemo(
    () => layout.keys.filter((k) => k.isBlack),
    [layout]
  );

  const gameNotes = useMemo<GameNoteItem[]>(() => {
    const items: GameNoteItem[] = [];
    for (const n of song.tracks.leftHand) {
      items.push({
        id: n.id,
        pitch: n.pitch,
        startStep: n.startStep,
        durationSteps: n.durationSteps,
        endStep: n.startStep + n.durationSteps,
        part: 'leftHand',
        accidental: n.accidental,
      });
    }
    for (const n of song.tracks.melody) {
      items.push({
        id: n.id,
        pitch: n.pitch,
        startStep: n.startStep,
        durationSteps: n.durationSteps,
        endStep: n.startStep + n.durationSteps,
        part: 'melody',
        accidental: n.accidental,
      });
    }
    return items;
  }, [song.tracks.leftHand, song.tracks.melody]);
  const gameNotesRef = useRef<GameNoteItem[]>(gameNotes);
  gameNotesRef.current = gameNotes;

  const hasAnyNotes = gameNotes.length > 0;

  const applyKeyGlowVisual = useCallback((midi: number) => {
    const el = keyGlowMapRef.current.get(midi);
    if (!el) return;
    const isManual = (manualPressedCountRef.current.get(midi) ?? 0) > 0;
    const activePart = keyBaseStateRef.current.get(midi) ?? 'none';

    if (isManual) {
      el.style.opacity = '1';
      el.style.background =
        activePart === 'leftHand'
          ? 'linear-gradient(to bottom, rgba(167,243,208,0.98) 0%, rgba(16,185,129,0.88) 45%, rgba(5,150,105,0.45) 100%)'
          : activePart === 'melody' || activePart === 'both'
            ? 'linear-gradient(to bottom, rgba(186,230,253,0.98) 0%, rgba(56,189,248,0.88) 45%, rgba(37,99,235,0.45) 100%)'
            : 'linear-gradient(to bottom, rgba(254,240,138,0.96) 0%, rgba(251,191,36,0.78) 45%, rgba(245,158,11,0.32) 100%)';
      el.style.boxShadow =
        activePart === 'leftHand'
          ? '0 0 18px rgba(52,211,153,0.85)'
          : activePart === 'melody' || activePart === 'both'
            ? '0 0 18px rgba(56,189,248,0.85)'
            : '0 0 16px rgba(251,191,36,0.8)';
    } else if (activePart === 'both') {
      el.style.opacity = '1';
      el.style.background =
        'linear-gradient(to bottom, rgba(224,242,254,0.96) 0%, rgba(56,189,248,0.85) 38%, rgba(16,185,129,0.75) 100%)';
      el.style.boxShadow = '0 0 18px rgba(56,189,248,0.82)';
    } else if (activePart === 'melody') {
      el.style.opacity = '1';
      el.style.background =
        'linear-gradient(to bottom, rgba(186,230,253,0.95) 0%, rgba(56,189,248,0.86) 35%, rgba(37,99,235,0.38) 100%)';
      el.style.boxShadow = '0 0 18px rgba(56,189,248,0.82)';
    } else if (activePart === 'leftHand') {
      el.style.opacity = '1';
      el.style.background =
        'linear-gradient(to bottom, rgba(167,243,208,0.95) 0%, rgba(52,211,153,0.86) 35%, rgba(5,150,105,0.38) 100%)';
      el.style.boxShadow = '0 0 18px rgba(52,211,153,0.82)';
    } else {
      el.style.opacity = '0';
      el.style.boxShadow = 'none';
    }
  }, []);

  const renderFrame = useCallback(
    (step: number) => {
      const canvas = canvasRef.current;
      const curLayout = layoutRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const width = curLayout.totalWidth;
      const height = canvas.height / dpr;
      if (width <= 0 || height <= 0) return;

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // 1. Clean dark obsidian background
      const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
      bgGrad.addColorStop(0, '#070b15');
      bgGrad.addColorStop(0.55, '#0d1425');
      bgGrad.addColorStop(1, '#121b30');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // Straight vertical subtle lane shading for black key columns
      for (let i = 0; i < curLayout.keys.length; i++) {
        const k = curLayout.keys[i];
        if (!k.isBlack) continue;
        ctx.fillStyle = 'rgba(0,0,0,0.24)';
        ctx.fillRect(k.x, 0, k.width, height);
      }

      // 2. Straight vertical lane lines (brighter white at every C octave)
      for (let i = 0; i < curLayout.keys.length; i++) {
        const k = curLayout.keys[i];
        if (k.isBlack) continue;
        ctx.beginPath();
        ctx.moveTo(k.x, 0);
        ctx.lineTo(k.x, height);
        if (k.isC) {
          ctx.strokeStyle = 'rgba(255,255,255,0.4)';
          ctx.lineWidth = 1.5;
        } else {
          ctx.strokeStyle = 'rgba(255,255,255,0.08)';
          ctx.lineWidth = 1;
        }
        ctx.stroke();
      }
      // Right outer edge line
      ctx.beginPath();
      ctx.moveTo(width, 0);
      ctx.lineTo(width, height);
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // 3. Horizontal beat & measure lines (visible window = 2 measures at 1.0×)
      const curSong = songRef.current;
      const curTicksPerMeasure = getTicksPerMeasure(curSong.timeSignature);
      const curTotalTicks = getTotalTicks(curSong);
      const lookaheadSteps = (curTicksPerMeasure * 2) / fallSpeedRef.current;
      const windowStart = step - 1;
      const windowEnd = step + lookaheadSteps;

      const firstBeat = Math.max(
        0,
        Math.floor(windowStart / TICKS_PER_BEAT) * TICKS_PER_BEAT
      );
      for (
        let beatStep = firstBeat;
        beatStep <= Math.min(curTotalTicks, windowEnd);
        beatStep += TICKS_PER_BEAT
      ) {
        const u = 1 - (beatStep - step) / lookaheadSteps;
        if (u < -0.02 || u > 1.02) continue;
        const p = projectHighwayPoint(0, u, width, height);
        const isMeasureLine = beatStep % curTicksPerMeasure === 0;
        ctx.beginPath();
        ctx.moveTo(0, p.y);
        ctx.lineTo(width, p.y);
        if (isMeasureLine) {
          ctx.strokeStyle = 'rgba(255,255,255,0.28)';
          ctx.lineWidth = 1.25;
        } else {
          ctx.strokeStyle = 'rgba(255,255,255,0.07)';
          ctx.lineWidth = 1;
        }
        ctx.stroke();

        if (isMeasureLine && p.y >= 12 && p.y <= height - 4) {
          const measureNum = Math.floor(beatStep / curTicksPerMeasure) + 1;
          ctx.fillStyle = 'rgba(226,232,240,0.72)';
          ctx.font = '700 11px system-ui, -apple-system, sans-serif';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'bottom';
          ctx.fillText(String(measureNum), 6, p.y - 3);
        }
      }

      // 4. Straight vertical falling notes (white-key lanes first, black-key lanes on top)
      const notes = gameNotesRef.current;
      const curLabelMode = labelModeRef.current;
      const activeKeyStates = new Map<number, 'melody' | 'leftHand' | 'both'>();

      const drawNote = (note: GameNoteItem, isBlackKeyNote: boolean) => {
        const geom = curLayout.keyByMidi.get(note.pitch);
        if (!geom) return;

        const isActiveNow = step >= note.startStep && step < note.endStep;
        if (isActiveNow) {
          const prev = activeKeyStates.get(note.pitch);
          if (!prev) {
            activeKeyStates.set(note.pitch, note.part);
          } else if (prev !== note.part) {
            activeKeyStates.set(note.pitch, 'both');
          }
        }

        if (note.endStep < windowStart || note.startStep > windowEnd) {
          return;
        }

        const rawUBot = 1 - (note.startStep - step) / lookaheadSteps;
        const rawUTop = 1 - (note.endStep - step) / lookaheadSteps;
        const uBot = Math.min(1, Math.max(0, rawUBot));
        const uTop = Math.min(1, Math.max(0, rawUTop));
        if (uBot <= uTop) return;

        const inset = Math.max(1, geom.width * (isBlackKeyNote ? 0.05 : 0.06));
        const x = geom.x + inset;
        const w = Math.max(2, geom.width - inset * 2);
        const yTop = projectHighwayPoint(x, uTop, width, height).y;
        const yBot = projectHighwayPoint(x, uBot, width, height).y;
        const blockHeight = yBot - yTop;
        if (blockHeight <= 0.5) return;

        const isMelody = note.part === 'melody';
        const isMuted = isMelody
          ? !melodyEnabledRef.current
          : !leftHandEnabledRef.current;

        ctx.save();
        ctx.globalAlpha = isMuted ? 0.3 : 1;

        if (isActiveNow && !isMuted) {
          ctx.shadowColor = isMelody
            ? 'rgba(56,189,248,0.9)'
            : 'rgba(52,211,153,0.9)';
          ctx.shadowBlur = 14;
        }

        const grad = ctx.createLinearGradient(0, yTop, 0, yBot);
        if (isMelody) {
          if (isBlackKeyNote) {
            grad.addColorStop(0, '#0284c7');
            grad.addColorStop(0.7, '#2563eb');
            grad.addColorStop(1, '#7dd3fc');
          } else {
            grad.addColorStop(0, '#0ea5e9');
            grad.addColorStop(0.65, '#3b82f6');
            grad.addColorStop(1, '#bae6fd');
          }
        } else {
          if (isBlackKeyNote) {
            grad.addColorStop(0, '#059669');
            grad.addColorStop(0.7, '#047857');
            grad.addColorStop(1, '#6ee7b7');
          } else {
            grad.addColorStop(0, '#10b981');
            grad.addColorStop(0.65, '#059669');
            grad.addColorStop(1, '#a7f3d0');
          }
        }

        drawRoundedRect(ctx, x, yTop, w, blockHeight, 5);
        ctx.fillStyle = grad;
        ctx.fill();

        ctx.shadowBlur = 0;
        ctx.strokeStyle = isMelody
          ? 'rgba(224,242,254,0.88)'
          : 'rgba(209,250,229,0.88)';
        ctx.lineWidth = isActiveNow ? 1.8 : 1;
        ctx.stroke();

        const capH = Math.min(4.5, blockHeight * 0.35);
        if (capH >= 1.5) {
          ctx.fillStyle = isMelody
            ? 'rgba(240,249,255,0.92)'
            : 'rgba(236,253,245,0.92)';
          ctx.fillRect(x + 1.5, yBot - capH, Math.max(1, w - 3), capH - 0.5);
        }

        if (curLabelMode !== 'off' && w >= 14 && blockHeight >= 15) {
          const text = formatGameNoteLabel(
            note.pitch,
            curLabelMode,
            note.accidental,
            curSong.keySignature
          );
          if (text) {
            const fontSize = Math.max(
              9,
              Math.min(curLabelMode === 'solfege' ? 11 : 13, w * 0.52)
            );
            ctx.font = `800 ${fontSize}px system-ui, -apple-system, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            ctx.fillStyle = isMelody ? '#082f49' : '#022c22';
            ctx.fillText(text, x + w / 2, yBot - Math.max(2, capH * 0.65));
          }
        }

        ctx.restore();
      };

      const blackNoteQueue: GameNoteItem[] = [];
      for (let i = 0; i < notes.length; i++) {
        const n = notes[i];
        const geom = curLayout.keyByMidi.get(n.pitch);
        if (!geom) continue;
        if (geom.isBlack) {
          blackNoteQueue.push(n);
        } else {
          drawNote(n, false);
        }
      }
      for (let i = 0; i < blackNoteQueue.length; i++) {
        drawNote(blackNoteQueue[i], true);
      }

      // 5. Update imperative piano key glow overlays (diffed for minimal DOM writes)
      const prevMap = keyBaseStateRef.current;
      const changed = new Set<number>();
      for (const [midi, prevState] of prevMap.entries()) {
        if (!activeKeyStates.has(midi) && prevState !== 'none') {
          prevMap.set(midi, 'none');
          changed.add(midi);
        }
      }
      for (const [midi, nextState] of activeKeyStates.entries()) {
        if (prevMap.get(midi) !== nextState) {
          prevMap.set(midi, nextState);
          changed.add(midi);
        }
      }
      changed.forEach((midi) => applyKeyGlowVisual(midi));

      // 6. Subtle top edge fade (20px) so all 2 measures stay clearly readable
      const topFadeH = Math.min(20, height * 0.08);
      const topFade = ctx.createLinearGradient(0, 0, 0, topFadeH);
      topFade.addColorStop(0, 'rgba(7,11,21,0.55)');
      topFade.addColorStop(1, 'rgba(7,11,21,0)');
      ctx.fillStyle = topFade;
      ctx.fillRect(0, 0, width, topFadeH);

      // 7. Hit-line bar & active radial glow bursts
      const hitLineY = height - 2;
      ctx.fillStyle = 'rgba(255,255,255,0.88)';
      ctx.shadowColor = 'rgba(186,230,253,0.75)';
      ctx.shadowBlur = 10;
      ctx.fillRect(0, hitLineY - 1.5, width, 3.5);
      ctx.shadowBlur = 0;

      for (const [midi, state] of activeKeyStates.entries()) {
        const geom = curLayout.keyByMidi.get(midi);
        if (!geom) continue;
        const color =
          state === 'leftHand'
            ? '52,211,153'
            : state === 'melody'
              ? '56,189,248'
              : '125,211,252';
        const r = Math.max(24, geom.width * 1.15);
        const glow = ctx.createRadialGradient(
          geom.centerX,
          hitLineY,
          2,
          geom.centerX,
          hitLineY,
          r
        );
        glow.addColorStop(0, `rgba(${color},0.72)`);
        glow.addColorStop(0.5, `rgba(${color},0.22)`);
        glow.addColorStop(1, `rgba(${color},0)`);
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(geom.centerX, hitLineY, r, Math.PI, 0);
        ctx.fill();
      }

      // Transient manual key-press ripple rings
      const nowMs = performance.now();
      const aliveBursts: HitBurst[] = [];
      for (let i = 0; i < hitBurstsRef.current.length; i++) {
        const b = hitBurstsRef.current[i];
        const age = nowMs - b.createdAt;
        if (age >= b.durationMs) continue;
        aliveBursts.push(b);
        const t = age / b.durationMs;
        const ease = 1 - Math.pow(1 - t, 3);
        const radius = 10 + ease * 26;
        const alpha = (1 - t) * 0.65;
        ctx.strokeStyle = b.color.replace('ALPHA', alpha.toFixed(3));
        ctx.lineWidth = (1 - t) * 2.5;
        ctx.beginPath();
        ctx.arc(b.x, hitLineY, radius, Math.PI, 0);
        ctx.stroke();
      }
      hitBurstsRef.current = aliveBursts;

      ctx.restore();

      // 8. Imperative HUD updates (progress bar, measure readout, lead-in countdown)
      const safeTotal = Math.max(1, curTotalTicks);
      const pct = Math.max(
        0,
        Math.min(100, (Math.max(0, step) / safeTotal) * 100)
      );
      if (progressFillRef.current) {
        progressFillRef.current.style.width = `${pct.toFixed(2)}%`;
      }
      if (measureReadoutRef.current) {
        if (step < 0) {
          measureReadoutRef.current.textContent = `準備 / ${curSong.measureCount}小節`;
        } else {
          const curM = Math.min(
            curSong.measureCount,
            Math.floor(step / curTicksPerMeasure) + 1
          );
          measureReadoutRef.current.textContent = `${curM} / ${curSong.measureCount} 小節`;
        }
      }
      if (countdownRef.current) {
        if (step < 0) {
          const beatsLeft = Math.max(1, Math.ceil(-step / TICKS_PER_BEAT));
          countdownRef.current.style.opacity = '1';
          countdownRef.current.textContent = `READY  ${beatsLeft}`;
        } else {
          countdownRef.current.style.opacity = '0';
        }
      }
    },
    [applyKeyGlowVisual]
  );

  const scheduleBurstLoop = useCallback(() => {
    if (burstRafRef.current !== null || isPlayingRef.current) return;
    const stepLoop = () => {
      burstRafRef.current = null;
      renderFrame(currentStepRef.current);
      if (hitBurstsRef.current.length > 0 && !isPlayingRef.current) {
        burstRafRef.current = window.requestAnimationFrame(stepLoop);
      }
    };
    burstRafRef.current = window.requestAnimationFrame(stepLoop);
  }, [renderFrame]);

  useImperativeHandle(
    ref,
    () => ({
      setPlayheadStep: (step: number | null, playing?: boolean) => {
        const nextStep = step ?? 0;
        if (playing !== undefined) {
          isPlayingRef.current = playing;
        }
        currentStepRef.current = nextStep;
        renderFrame(nextStep);
      },
    }),
    [renderFrame]
  );

  // Measure shared container width & highway height with ResizeObserver
  useLayoutEffect(() => {
    const stageEl = stageRef.current;
    const highwayEl = highwayRef.current;
    if (!stageEl || !highwayEl) return;

    const syncSize = () => {
      const nextW = Math.max(320, Math.round(stageEl.clientWidth));
      const nextH = Math.max(140, Math.round(highwayEl.clientHeight));
      setCanvasWidth(nextW);
      setHighwayHeight(nextH);
    };

    syncSize();
    const observer = new ResizeObserver(syncSize);
    observer.observe(stageEl);
    observer.observe(highwayEl);
    return () => observer.disconnect();
  }, []);

  // Size canvas backing buffer with DPR and redraw when dimensions/options/song change
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(canvasWidth * dpr);
    canvas.height = Math.round(highwayHeight * dpr);
    canvas.style.width = `${canvasWidth}px`;
    canvas.style.height = `${highwayHeight}px`;
    renderFrame(currentStepRef.current);
  }, [
    canvasWidth,
    highwayHeight,
    song,
    melodyEnabled,
    leftHandEnabled,
    fallSpeed,
    rangeMode,
    labelMode,
    renderFrame,
  ]);

  // Native non-passive wheel scrolling on the highway
  useEffect(() => {
    const el = highwayRef.current;
    if (!el) return;
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const curSong = songRef.current;
      const curTicksPerMeasure = getTicksPerMeasure(curSong.timeSignature);
      const curTotalTicks = getTotalTicks(curSong);
      const lookaheadSteps = (curTicksPerMeasure * 2) / fallSpeedRef.current;
      const nextStep = computeDragScrollStep({
        startStep: Math.max(0, currentStepRef.current),
        deltaY: e.deltaY,
        highwayHeight: highwayHeightRef.current,
        lookaheadSteps,
        maxStep: curTotalTicks,
      });
      onSeekStep(nextStep);
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [onSeekStep]);

  // Clear RAF on unmount
  useEffect(() => {
    return () => {
      if (burstRafRef.current !== null) {
        window.cancelAnimationFrame(burstRafRef.current);
      }
    };
  }, []);

  const handleHighwayPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!e.isPrimary) return;
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if unsupported
      }
      const wasPlaying = isPlayingRef.current;
      if (wasPlaying) {
        onPausePlayback();
      }
      highwayDragRef.current = {
        pointerId: e.pointerId,
        startClientY: e.clientY,
        startStep: Math.max(0, currentStepRef.current),
        wasPlaying,
      };
    },
    [onPausePlayback]
  );

  const handleHighwayPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const drag = highwayDragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      const curSong = songRef.current;
      const curTicksPerMeasure = getTicksPerMeasure(curSong.timeSignature);
      const curTotalTicks = getTotalTicks(curSong);
      const lookaheadSteps = (curTicksPerMeasure * 2) / fallSpeedRef.current;
      const nextStep = computeDragScrollStep({
        startStep: drag.startStep,
        deltaY: e.clientY - drag.startClientY,
        highwayHeight: highwayHeightRef.current,
        lookaheadSteps,
        maxStep: curTotalTicks,
      });
      onSeekStep(nextStep);
    },
    [onSeekStep]
  );

  const handleHighwayPointerEnd = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const drag = highwayDragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      highwayDragRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      if (drag.wasPlaying) {
        onResumeFromStep(Math.max(0, currentStepRef.current));
      }
    },
    [onResumeFromStep]
  );

  const handleKeyPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>, midi: number) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if unsupported
      }

      activePointersRef.current.set(e.pointerId, midi);
      manualPressedCountRef.current.set(
        midi,
        (manualPressedCountRef.current.get(midi) ?? 0) + 1
      );
      applyKeyGlowVisual(midi);

      const defaultPart: PartId = midi < 60 ? 'leftHand' : 'melody';
      onPlayKey(midi, defaultPart);

      const geom = layoutRef.current.keyByMidi.get(midi);
      if (geom) {
        hitBurstsRef.current.push({
          x: geom.centerX,
          color: 'rgba(251,191,36,ALPHA)',
          createdAt: performance.now(),
          durationMs: 280,
        });
        scheduleBurstLoop();
      }
    },
    [applyKeyGlowVisual, onPlayKey, scheduleBurstLoop]
  );

  const releasePointerKey = useCallback(
    (pointerId: number) => {
      const midi = activePointersRef.current.get(pointerId);
      if (midi === undefined) return;
      activePointersRef.current.delete(pointerId);
      const nextCount = Math.max(
        0,
        (manualPressedCountRef.current.get(midi) ?? 1) - 1
      );
      if (nextCount === 0) {
        manualPressedCountRef.current.delete(midi);
      } else {
        manualPressedCountRef.current.set(midi, nextCount);
      }
      applyKeyGlowVisual(midi);
    },
    [applyKeyGlowVisual]
  );

  const seekFromClientX = useCallback(
    (clientX: number) => {
      const el = scrubTrackRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      onSeekStep(ratio * Math.max(1, totalTicks));
    },
    [onSeekStep, totalTicks]
  );

  const handleScrubPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary) return;
    scrubPointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    seekFromClientX(e.clientX);
  };

  const handleScrubPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (scrubPointerIdRef.current !== e.pointerId) return;
    seekFromClientX(e.clientX);
  };

  const handleScrubPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (scrubPointerIdRef.current !== e.pointerId) return;
    scrubPointerIdRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const songTitleText = song.title.trim() || '無題の曲';

  return (
    <section
      ref={stageRef}
      className="no-select flex min-h-0 flex-1 flex-col overflow-hidden bg-[#0b0f1a] text-white"
    >
      {/* Compact Dark HUD Bar */}
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-[#0d1220]/95 px-2.5 backdrop-blur-xs sm:px-3">
        <div className="flex min-w-0 shrink items-center gap-2">
          <span className="truncate text-xs font-bold text-stone-100">
            {songTitleText}
          </span>
          <span className="shrink-0 rounded-full border border-white/15 bg-white/10 px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap text-stone-200">
            {keyOption.shortLabel} {song.timeSignature.numerator}/
            {song.timeSignature.denominator}
          </span>
          <span
            ref={measureReadoutRef}
            className="shrink-0 text-[11px] font-bold tabular-nums whitespace-nowrap text-sky-300"
          >
            1 / {song.measureCount} 小節
          </span>
        </div>

        {/* Interactive progress scrub bar */}
        <div
          ref={scrubTrackRef}
          role="slider"
          aria-label="再生位置シーク"
          aria-valuemin={0}
          aria-valuemax={Math.max(1, Math.round(totalTicks / ticksPerMeasure))}
          onPointerDown={handleScrubPointerDown}
          onPointerMove={handleScrubPointerMove}
          onPointerUp={handleScrubPointerEnd}
          onPointerCancel={handleScrubPointerEnd}
          style={{ touchAction: 'none' }}
          className="relative mx-1 flex h-5 max-w-[360px] flex-1 cursor-pointer items-center"
        >
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
            <div
              ref={progressFillRef}
              className="h-full rounded-full bg-gradient-to-r from-sky-400 to-emerald-400"
              style={{ width: '0%' }}
            />
          </div>
        </div>

        {/* Hand color legend */}
        <div className="flex shrink-0 items-center gap-2.5 text-[11px] font-bold whitespace-nowrap">
          <span className="inline-flex items-center gap-1 text-sky-300">
            <span className="h-2 w-2 rounded-full bg-sky-400" />
            右手
          </span>
          <span className="inline-flex items-center gap-1 text-emerald-300">
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            左手
          </span>
        </div>
      </div>

      {/* Straight Vertical Falling-Notes Highway (drag vertically or wheel to scrub) */}
      <div
        ref={highwayRef}
        onPointerDown={handleHighwayPointerDown}
        onPointerMove={handleHighwayPointerMove}
        onPointerUp={handleHighwayPointerEnd}
        onPointerCancel={handleHighwayPointerEnd}
        onLostPointerCapture={handleHighwayPointerEnd}
        style={{ touchAction: 'none' }}
        title="上下にドラッグ／スクロールして再生位置を移動"
        className="relative min-h-0 flex-1 cursor-grab overflow-hidden active:cursor-grabbing"
      >
        <canvas ref={canvasRef} className="block h-full w-full" />

        {/* Lead-in Countdown Overlay */}
        <div
          ref={countdownRef}
          style={{ opacity: 0 }}
          className="pointer-events-none absolute inset-x-0 top-1/3 text-center text-3xl font-black tracking-widest text-amber-200 drop-shadow-[0_2px_16px_rgba(251,191,36,0.7)] transition-opacity duration-150 sm:text-4xl"
        />

        {/* Empty-song gentle hint */}
        {!hasAnyNotes && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-6">
            <div className="max-w-md rounded-2xl border border-white/15 bg-slate-900/75 px-5 py-4 text-center text-sm font-semibold text-stone-200 shadow-lg backdrop-blur-xs">
              まだ音符がありません。編集画面で音符を入力するか、下の鍵盤をタップして試奏できます。
            </div>
          </div>
        )}
      </div>

      {/* Pixel-Aligned Interactive Half-Height Piano Keyboard */}
      <div
        role="group"
        aria-label="演奏用ピアノ鍵盤"
        style={{ touchAction: 'none' }}
        className="relative h-[86px] shrink-0 overflow-hidden border-t-2 border-white/80 bg-[#0c101b] sm:h-[100px] lg:h-[110px]"
      >
        {/* White Keys */}
        {whiteKeys.map((k) => {
          const label = formatGameNoteLabel(
            k.midi,
            labelMode,
            undefined,
            song.keySignature,
            true
          );
          return (
            <div
              key={k.midi}
              data-midi={k.midi}
              onPointerDown={(e) => handleKeyPointerDown(e, k.midi)}
              onPointerUp={(e) => releasePointerKey(e.pointerId)}
              onPointerCancel={(e) => releasePointerKey(e.pointerId)}
              onLostPointerCapture={(e) => releasePointerKey(e.pointerId)}
              style={{
                left: `${k.x}px`,
                width: `${k.width}px`,
              }}
              className="absolute inset-y-0 flex cursor-pointer flex-col justify-end rounded-b-[4px] border-r border-stone-300 bg-gradient-to-b from-stone-100 via-white to-stone-200 pb-1.5 text-center shadow-[inset_0_-2px_4px_rgba(0,0,0,0.08)]"
            >
              <div
                ref={(el) => {
                  if (el) keyGlowMapRef.current.set(k.midi, el);
                  else keyGlowMapRef.current.delete(k.midi);
                }}
                style={{ opacity: 0 }}
                className="pointer-events-none absolute inset-0 rounded-b-[4px] transition-opacity duration-75"
              />
              {label && (
                <span
                  className={`pointer-events-none relative z-10 font-bold leading-none select-none ${
                    k.isC ? 'text-stone-900' : 'text-stone-500'
                  }`}
                  style={{
                    fontSize: `${Math.max(8, Math.min(labelMode === 'solfege' ? 10 : 12, k.width * 0.36))}px`,
                  }}
                >
                  {label}
                </span>
              )}
            </div>
          );
        })}

        {/* Black Keys */}
        {blackKeys.map((k) => {
          const label =
            k.width >= 15
              ? formatGameNoteLabel(
                  k.midi,
                  labelMode,
                  undefined,
                  song.keySignature
                )
              : '';
          return (
            <div
              key={k.midi}
              data-midi={k.midi}
              onPointerDown={(e) => handleKeyPointerDown(e, k.midi)}
              onPointerUp={(e) => releasePointerKey(e.pointerId)}
              onPointerCancel={(e) => releasePointerKey(e.pointerId)}
              onLostPointerCapture={(e) => releasePointerKey(e.pointerId)}
              style={{
                left: `${k.x}px`,
                width: `${k.width}px`,
              }}
              className="absolute top-0 z-10 flex h-[58%] cursor-pointer flex-col justify-end rounded-b-[3px] border border-stone-950 bg-gradient-to-b from-stone-800 via-stone-900 to-black pb-1 text-center shadow-[0_3px_5px_rgba(0,0,0,0.45),inset_0_1px_1px_rgba(255,255,255,0.2)]"
            >
              <div
                ref={(el) => {
                  if (el) keyGlowMapRef.current.set(k.midi, el);
                  else keyGlowMapRef.current.delete(k.midi);
                }}
                style={{ opacity: 0 }}
                className="pointer-events-none absolute inset-0 rounded-b-[3px] transition-opacity duration-75"
              />
              {label && (
                <span
                  className="pointer-events-none relative z-10 font-bold leading-none text-stone-300 select-none"
                  style={{
                    fontSize: `${Math.max(7, Math.min(9, k.width * 0.42))}px`,
                  }}
                >
                  {label}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
});
