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
  getPlaybackEndTicks,
  getTicksPerMeasure,
  getTotalTicks,
} from '../music/pitchUtils';
import {
  computeKeyboardLayout,
  computeSongKeyboardRange,
  evaluateNoteHit,
  formatGameNoteLabel,
  projectHighwayPoint,
  type FallSpeedPreset,
  type GameNoteItem,
  type HitJudgment,
  type KeyboardRangeMode,
  type NoteLabelMode,
} from '../music/rhythmGame';
import type { PartId, Song } from '../types/music';

export interface RhythmGameViewHandle {
  setPlayheadStep: (step: number | null, isPlaying?: boolean) => void;
  resetStats: () => void;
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
  onTogglePlay: () => void;
}

interface HitBurst {
  x: number;
  color: string;
  createdAt: number;
  durationMs: number;
  strong: boolean;
}

interface JudgmentBanner {
  id: number;
  judgment: HitJudgment;
  combo: number;
  points: number;
}

const JUDGMENT_STYLES: Record<HitJudgment, string> = {
  PERFECT: 'text-amber-300 drop-shadow-[0_0_12px_rgba(252,211,77,0.8)]',
  GREAT: 'text-sky-300 drop-shadow-[0_0_12px_rgba(56,189,248,0.8)]',
  GOOD: 'text-emerald-300 drop-shadow-[0_0_10px_rgba(52,211,153,0.75)]',
};

function drawRoundedTrapezoid(
  ctx: CanvasRenderingContext2D,
  xTopL: number,
  xTopR: number,
  yTop: number,
  xBotL: number,
  xBotR: number,
  yBot: number
): void {
  const h = yBot - yTop;
  if (h <= 0.5) return;
  const rTop = Math.min(4, Math.max(0, (xTopR - xTopL) * 0.25), h * 0.35);
  const rBot = Math.min(5, Math.max(0, (xBotR - xBotL) * 0.25), h * 0.35);

  ctx.beginPath();
  ctx.moveTo(xTopL + rTop, yTop);
  ctx.lineTo(xTopR - rTop, yTop);
  ctx.quadraticCurveTo(xTopR, yTop, xTopR + (xBotR - xTopR) * (rTop / Math.max(1, h)), yTop + rTop);
  ctx.lineTo(xBotR - (xBotR - xTopR) * (rBot / Math.max(1, h)), yBot - rBot);
  ctx.quadraticCurveTo(xBotR, yBot, xBotR - rBot, yBot);
  ctx.lineTo(xBotL + rBot, yBot);
  ctx.quadraticCurveTo(xBotL, yBot, xBotL + (xTopL - xBotL) * (rBot / Math.max(1, h)), yBot - rBot);
  ctx.lineTo(xTopL - (xTopL - xBotL) * (rTop / Math.max(1, h)), yTop + rTop);
  ctx.quadraticCurveTo(xTopL, yTop, xTopL + rTop, yTop);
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
  const keyBaseStateRef = useRef<Map<number, 'none' | 'melody' | 'leftHand' | 'both'>>(
    new Map()
  );
  const manualPressedCountRef = useRef<Map<number, number>>(new Map());
  const activePointersRef = useRef<Map<number, number>>(new Map());
  const scrubPointerIdRef = useRef<number | null>(null);

  const currentStepRef = useRef<number>(0);
  const lastStepRef = useRef<number>(0);
  const isPlayingRef = useRef<boolean>(isPlaying);
  isPlayingRef.current = isPlaying;

  const judgedIdsRef = useRef<Set<string>>(new Set());
  const hitBurstsRef = useRef<HitBurst[]>([]);
  const burstRafRef = useRef<number | null>(null);
  const bannerTimerRef = useRef<number | null>(null);
  const bannerCounterRef = useRef<number>(0);

  const [canvasWidth, setCanvasWidth] = useState<number>(1024);
  const [highwayHeight, setHighwayHeight] = useState<number>(420);
  const [score, setScore] = useState<number>(0);
  const [combo, setCombo] = useState<number>(0);
  const [banner, setBanner] = useState<JudgmentBanner | null>(null);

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
  const playbackEndTicks = useMemo(() => getPlaybackEndTicks(song), [song]);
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

      // 1. Deep obsidian sky background with subtle horizon glow
      const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
      bgGrad.addColorStop(0, '#050811');
      bgGrad.addColorStop(0.55, '#0d1426');
      bgGrad.addColorStop(1, '#141e35');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // Subtle atmospheric lane wash for black key columns
      for (let i = 0; i < curLayout.keys.length; i++) {
        const k = curLayout.keys[i];
        if (!k.isBlack) continue;
        const pTopL = projectHighwayPoint(k.x, 0, width, height);
        const pTopR = projectHighwayPoint(k.x + k.width, 0, width, height);
        const pBotL = projectHighwayPoint(k.x, 1, width, height);
        const pBotR = projectHighwayPoint(k.x + k.width, 1, width, height);
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.beginPath();
        ctx.moveTo(pTopL.x, pTopL.y);
        ctx.lineTo(pTopR.x, pTopR.y);
        ctx.lineTo(pBotR.x, pBotR.y);
        ctx.lineTo(pBotL.x, pBotL.y);
        ctx.closePath();
        ctx.fill();
      }

      // 2. Perspective vertical lane lines (crisp white lines at every C octave)
      for (let i = 0; i < curLayout.keys.length; i++) {
        const k = curLayout.keys[i];
        if (k.isBlack) continue;
        const pTop = projectHighwayPoint(k.x, 0, width, height);
        const pBot = projectHighwayPoint(k.x, 1, width, height);
        ctx.beginPath();
        ctx.moveTo(pTop.x, pTop.y);
        ctx.lineTo(pBot.x, pBot.y);
        if (k.isC) {
          ctx.strokeStyle = 'rgba(255,255,255,0.42)';
          ctx.lineWidth = 1.5;
        } else {
          ctx.strokeStyle = 'rgba(255,255,255,0.08)';
          ctx.lineWidth = 1;
        }
        ctx.stroke();
      }
      // Right outer edge line
      const rightTop = projectHighwayPoint(width, 0, width, height);
      const rightBot = projectHighwayPoint(width, 1, width, height);
      ctx.beginPath();
      ctx.moveTo(rightTop.x, rightTop.y);
      ctx.lineTo(rightBot.x, rightBot.y);
      ctx.strokeStyle = 'rgba(255,255,255,0.3)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // 3. Scrolling horizontal beat & measure lines
      const curSong = songRef.current;
      const curTicksPerMeasure = getTicksPerMeasure(curSong.timeSignature);
      const curTotalTicks = getTotalTicks(curSong);
      const lookaheadSteps = 16 / fallSpeedRef.current;
      const windowStart = step - 1.5;
      const windowEnd = step + lookaheadSteps;

      const firstBeat = Math.max(0, Math.floor(windowStart / TICKS_PER_BEAT) * TICKS_PER_BEAT);
      for (let beatStep = firstBeat; beatStep <= Math.min(curTotalTicks, windowEnd); beatStep += TICKS_PER_BEAT) {
        const u = 1 - (beatStep - step) / lookaheadSteps;
        if (u < 0 || u > 1.02) continue;
        const pL = projectHighwayPoint(0, u, width, height);
        const pR = projectHighwayPoint(width, u, width, height);
        const isMeasureLine = beatStep % curTicksPerMeasure === 0;
        ctx.beginPath();
        ctx.moveTo(pL.x, pL.y);
        ctx.lineTo(pR.x, pR.y);
        if (isMeasureLine) {
          ctx.strokeStyle = `rgba(255,255,255,${(0.08 + u * 0.2).toFixed(3)})`;
          ctx.lineWidth = 1.25;
        } else {
          ctx.strokeStyle = `rgba(255,255,255,${(0.02 + u * 0.06).toFixed(3)})`;
          ctx.lineWidth = 1;
        }
        ctx.stroke();

        if (isMeasureLine && u > 0.05 && u < 0.98) {
          const measureNum = Math.floor(beatStep / curTicksPerMeasure) + 1;
          ctx.fillStyle = `rgba(226,232,240,${(0.25 + u * 0.45).toFixed(3)})`;
          ctx.font = `700 ${Math.round(9 + u * 3)}px system-ui, -apple-system, sans-serif`;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'bottom';
          ctx.fillText(String(measureNum), pL.x + 6, pL.y - 3);
        }
      }

      // 4. Falling notes (white-key lanes first, then black-key lanes on top)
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

        const inset = Math.max(0.8, geom.width * (isBlackKeyNote ? 0.05 : 0.06));
        const xL = geom.x + inset;
        const xR = geom.x + geom.width - inset;

        const pTopL = projectHighwayPoint(xL, uTop, width, height);
        const pTopR = projectHighwayPoint(xR, uTop, width, height);
        const pBotL = projectHighwayPoint(xL, uBot, width, height);
        const pBotR = projectHighwayPoint(xR, uBot, width, height);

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

        const grad = ctx.createLinearGradient(0, pTopL.y, 0, pBotL.y);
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

        drawRoundedTrapezoid(
          ctx,
          pTopL.x,
          pTopR.x,
          pTopL.y,
          pBotL.x,
          pBotR.x,
          pBotL.y
        );
        ctx.fillStyle = grad;
        ctx.fill();

        // Subtle crisp outline + glowing leading front cap
        ctx.shadowBlur = 0;
        ctx.strokeStyle = isMelody
          ? 'rgba(224,242,254,0.85)'
          : 'rgba(209,250,229,0.85)';
        ctx.lineWidth = isActiveNow ? 1.8 : 1;
        ctx.stroke();

        const blockHeight = pBotL.y - pTopL.y;
        const capH = Math.min(4.5, blockHeight * 0.35);
        if (capH >= 1.5) {
          ctx.fillStyle = isMelody
            ? 'rgba(240,249,255,0.92)'
            : 'rgba(236,253,245,0.92)';
          ctx.fillRect(pBotL.x + 1.5, pBotL.y - capH, Math.max(1, pBotR.x - pBotL.x - 3), capH - 0.5);
        }

        // Crisp note label near the leading bottom edge
        const botWidth = pBotR.x - pBotL.x;
        if (curLabelMode !== 'off' && botWidth >= 14 && blockHeight >= 15) {
          const text = formatGameNoteLabel(
            note.pitch,
            curLabelMode,
            note.accidental,
            curSong.keySignature
          );
          if (text) {
            const fontSize = Math.max(
              9,
              Math.min(curLabelMode === 'solfege' ? 11 : 13, botWidth * 0.52)
            );
            ctx.font = `800 ${fontSize}px system-ui, -apple-system, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            ctx.fillStyle = isMelody ? '#082f49' : '#022c22';
            ctx.fillText(
              text,
              (pBotL.x + pBotR.x) / 2,
              pBotL.y - Math.max(2, capH * 0.65)
            );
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

      // 6. Top horizon fade mask for smooth note emergence
      const topFade = ctx.createLinearGradient(0, 0, 0, Math.min(72, height * 0.24));
      topFade.addColorStop(0, 'rgba(5,8,17,0.94)');
      topFade.addColorStop(1, 'rgba(5,8,17,0)');
      ctx.fillStyle = topFade;
      ctx.fillRect(0, 0, width, Math.min(72, height * 0.24));

      // 7. Hit-line bar & active radial glow bursts
      const hitLineY = height - 2;
      ctx.fillStyle = 'rgba(255,255,255,0.86)';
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

      // Transient manual hit burst rings
      const nowMs = performance.now();
      const aliveBursts: HitBurst[] = [];
      for (let i = 0; i < hitBurstsRef.current.length; i++) {
        const b = hitBurstsRef.current[i];
        const age = nowMs - b.createdAt;
        if (age >= b.durationMs) continue;
        aliveBursts.push(b);
        const t = age / b.durationMs;
        const ease = 1 - Math.pow(1 - t, 3);
        const radius = (b.strong ? 14 : 10) + ease * (b.strong ? 44 : 26);
        const alpha = (1 - t) * (b.strong ? 0.9 : 0.65);
        ctx.strokeStyle = b.color.replace('ALPHA', alpha.toFixed(3));
        ctx.lineWidth = (1 - t) * (b.strong ? 4 : 2.5);
        ctx.beginPath();
        ctx.arc(b.x, hitLineY, radius, Math.PI, 0);
        ctx.stroke();
      }
      hitBurstsRef.current = aliveBursts;

      ctx.restore();

      // 8. Imperative HUD updates (progress bar, measure readout, lead-in countdown)
      const safeEnd = Math.max(1, getPlaybackEndTicks(curSong));
      const pct = Math.max(0, Math.min(100, (Math.max(0, step) / safeEnd) * 100));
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
        // Reset judged set when song loops back to start
        if (nextStep < lastStepRef.current - 4) {
          judgedIdsRef.current.clear();
        }
        lastStepRef.current = nextStep;
        currentStepRef.current = nextStep;
        renderFrame(nextStep);
      },
      resetStats: () => {
        judgedIdsRef.current.clear();
        setScore(0);
        setCombo(0);
        setBanner(null);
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

  // Clear timers / RAF on unmount
  useEffect(() => {
    return () => {
      if (burstRafRef.current !== null) {
        window.cancelAnimationFrame(burstRafRef.current);
      }
      if (bannerTimerRef.current !== null) {
        window.clearTimeout(bannerTimerRef.current);
      }
    };
  }, []);

  const showJudgmentBanner = useCallback(
    (judgment: HitJudgment, nextCombo: number, points: number) => {
      bannerCounterRef.current += 1;
      setBanner({
        id: bannerCounterRef.current,
        judgment,
        combo: nextCombo,
        points,
      });
      if (bannerTimerRef.current !== null) {
        window.clearTimeout(bannerTimerRef.current);
      }
      bannerTimerRef.current = window.setTimeout(() => {
        setBanner(null);
        bannerTimerRef.current = null;
      }, 600);
    },
    []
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
      let hitStrong = false;
      let burstColor = 'rgba(251,191,36,ALPHA)';

      if (isPlayingRef.current) {
        const result = evaluateNoteHit({
          pitch: midi,
          currentStep: currentStepRef.current,
          tempo: songRef.current.tempo,
          notes: gameNotesRef.current,
          judgedIds: judgedIdsRef.current,
        });
        if (result) {
          judgedIdsRef.current.add(result.noteId);
          hitStrong = true;
          burstColor =
            result.judgment === 'PERFECT'
              ? 'rgba(252,211,77,ALPHA)'
              : result.judgment === 'GREAT'
                ? 'rgba(56,189,248,ALPHA)'
                : 'rgba(52,211,153,ALPHA)';
          setScore((prev) => prev + result.points);
          setCombo((prev) => {
            const next = prev + 1;
            showJudgmentBanner(result.judgment, next, result.points);
            return next;
          });
        }
      }

      if (geom) {
        hitBurstsRef.current.push({
          x: geom.centerX,
          color: burstColor,
          createdAt: performance.now(),
          durationMs: hitStrong ? 420 : 280,
          strong: hitStrong,
        });
        scheduleBurstLoop();
      }
    },
    [applyKeyGlowVisual, onPlayKey, scheduleBurstLoop, showJudgmentBanner]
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
      const targetStep = ratio * Math.max(1, playbackEndTicks);
      onSeekStep(targetStep);
    },
    [onSeekStep, playbackEndTicks]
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
          aria-valuemax={Math.max(1, Math.round(playbackEndTicks / ticksPerMeasure))}
          onPointerDown={handleScrubPointerDown}
          onPointerMove={handleScrubPointerMove}
          onPointerUp={handleScrubPointerEnd}
          onPointerCancel={handleScrubPointerEnd}
          style={{ touchAction: 'none' }}
          className="relative mx-1 flex h-5 max-w-[320px] flex-1 cursor-pointer items-center"
        >
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
            <div
              ref={progressFillRef}
              className="h-full rounded-full bg-gradient-to-r from-sky-400 to-emerald-400"
              style={{ width: '0%' }}
            />
          </div>
        </div>

        {/* Legend + Score/Combo */}
        <div className="flex shrink-0 items-center gap-2 text-[11px] font-bold whitespace-nowrap">
          <span className="hidden items-center gap-1 text-sky-300 sm:inline-flex">
            <span className="h-2 w-2 rounded-full bg-sky-400" />
            右手
          </span>
          <span className="hidden items-center gap-1 text-emerald-300 sm:inline-flex">
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            左手
          </span>
          <span className="rounded-full border border-white/15 bg-white/10 px-2 py-0.5 tabular-nums text-amber-200">
            SCORE {score}
            {combo > 1 && (
              <span className="ml-1.5 text-sky-300">{combo} COMBO</span>
            )}
          </span>
        </div>
      </div>

      {/* 2.5D Perspective Falling-Notes Highway */}
      <div ref={highwayRef} className="relative min-h-0 flex-1 overflow-hidden">
        <canvas ref={canvasRef} className="block h-full w-full" />

        {/* Lead-in Countdown Overlay */}
        <div
          ref={countdownRef}
          style={{ opacity: 0 }}
          className="pointer-events-none absolute inset-x-0 top-1/3 text-center text-3xl font-black tracking-widest text-amber-200 drop-shadow-[0_2px_16px_rgba(251,191,36,0.7)] transition-opacity duration-150 sm:text-4xl"
        />

        {/* Hit Judgment Banner */}
        {banner && (
          <div
            key={banner.id}
            className="pointer-events-none absolute inset-x-0 bottom-10 flex flex-col items-center justify-center"
          >
            <div
              className={`text-2xl font-black tracking-wider sm:text-3xl ${JUDGMENT_STYLES[banner.judgment]}`}
            >
              {banner.judgment}!
            </div>
            {banner.combo > 1 && (
              <div className="mt-0.5 text-xs font-extrabold tracking-widest text-white/90">
                {banner.combo} COMBO (+{banner.points})
              </div>
            )}
          </div>
        )}

        {/* Empty-song gentle hint */}
        {!hasAnyNotes && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-6">
            <div className="max-w-md rounded-2xl border border-white/15 bg-slate-900/75 px-5 py-4 text-center text-sm font-semibold text-stone-200 shadow-lg backdrop-blur-xs">
              まだ音符がありません。編集画面で音符を入力するか、下の鍵盤をタップして試奏できます。
            </div>
          </div>
        )}
      </div>

      {/* Pixel-Aligned Interactive Multi-Touch Piano Keyboard */}
      <div
        role="group"
        aria-label="演奏用ピアノ鍵盤"
        style={{ touchAction: 'none' }}
        className="relative h-[172px] shrink-0 overflow-hidden border-t-2 border-white/80 bg-[#0c101b] sm:h-[200px] lg:h-[220px]"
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
              className="absolute inset-y-0 flex cursor-pointer flex-col justify-end rounded-b-[5px] border-r border-stone-300 bg-gradient-to-b from-stone-100 via-white to-stone-200 pb-2 text-center shadow-[inset_0_-3px_6px_rgba(0,0,0,0.08)]"
            >
              {/* Luminous vertical active key beam overlay */}
              <div
                ref={(el) => {
                  if (el) keyGlowMapRef.current.set(k.midi, el);
                  else keyGlowMapRef.current.delete(k.midi);
                }}
                style={{ opacity: 0 }}
                className="pointer-events-none absolute inset-0 rounded-b-[5px] transition-opacity duration-75"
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
              className="absolute top-0 z-10 flex h-[61%] cursor-pointer flex-col justify-end rounded-b-[4px] border border-stone-950 bg-gradient-to-b from-stone-800 via-stone-900 to-black pb-1.5 text-center shadow-[0_4px_6px_rgba(0,0,0,0.45),inset_0_1px_1px_rgba(255,255,255,0.2)]"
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
