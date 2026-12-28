import React, { useImperativeHandle, useMemo, useRef } from 'react';
import { LEFT_HAND_RANGE, MELODY_RANGE, getTotalTicks } from '../music/pitchUtils';
import type { Song } from '../types/music';

export interface SongMinimapHandle {
  setPlayheadStep: (step: number | null) => void;
}

interface SongMinimapProps {
  song: Song;
  visibleStartMeasure: number;
  visibleEndMeasure: number;
  onJumpToMeasure: (centerMeasureFloat: number) => void;
}

function pitchToMinimapY(pitch: number): number {
  const minPitch = LEFT_HAND_RANGE.min;
  const maxPitch = MELODY_RANGE.max;
  const span = Math.max(1, maxPitch - minPitch);
  const clamped = Math.max(minPitch, Math.min(maxPitch, pitch));
  return Math.round(((maxPitch - clamped) / span) * 18) + 2;
}

export const SongMinimap = React.forwardRef<SongMinimapHandle, SongMinimapProps>(
  function SongMinimap(
    { song, visibleStartMeasure, visibleEndMeasure, onJumpToMeasure },
    ref
  ) {
    const trackRef = useRef<HTMLDivElement | null>(null);
    const playheadRef = useRef<HTMLDivElement | null>(null);
    const activePointerIdRef = useRef<number | null>(null);

    const totalTicks = Math.max(1, getTotalTicks(song));

    useImperativeHandle(
      ref,
      () => ({
        setPlayheadStep: (step: number | null) => {
          const el = playheadRef.current;
          if (!el) return;
          if (step === null) {
            el.style.opacity = '0';
            return;
          }
          const pct = Math.max(0, Math.min(100, (step / totalTicks) * 100));
          el.style.opacity = '1';
          el.style.left = `${pct}%`;
        },
      }),
      [totalTicks]
    );

    const jumpFromClientX = (clientX: number) => {
      const track = trackRef.current;
      if (!track) return;
      const rect = track.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      onJumpToMeasure(ratio * song.measureCount);
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!e.isPrimary) return;
      activePointerIdRef.current = e.pointerId;
      e.currentTarget.setPointerCapture(e.pointerId);
      jumpFromClientX(e.clientX);
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      if (activePointerIdRef.current !== e.pointerId) return;
      jumpFromClientX(e.clientX);
    };

    const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
      if (activePointerIdRef.current !== e.pointerId) return;
      activePointerIdRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    };

    const markerMeasures = useMemo(() => {
      const step =
        song.measureCount <= 16 ? 4 : song.measureCount <= 64 ? 8 : 16;
      const list: number[] = [];
      for (let m = 0; m < song.measureCount; m += step) {
        list.push(m);
      }
      return list;
    }, [song.measureCount]);

    const startLabel = Math.max(1, Math.floor(visibleStartMeasure) + 1);
    const endLabel = Math.min(
      song.measureCount,
      Math.max(startLabel, Math.ceil(visibleEndMeasure - 0.05))
    );

    const startPct = Math.max(
      0,
      Math.min(100, (visibleStartMeasure / Math.max(1, song.measureCount)) * 100)
    );
    const spanPct =
      ((visibleEndMeasure - visibleStartMeasure) / Math.max(1, song.measureCount)) *
      100;
    const widthPct = Math.max(3.5, Math.min(100 - startPct, spanPct));

    return (
      <div className="no-select flex h-7 shrink-0 items-stretch border-t border-stone-300 bg-stone-200/80">
        {/* Current visible measure range readout aligned with Piano Keyboard gutter */}
        <div
          aria-label="現在表示中の小節"
          title={`現在表示中: ${startLabel}〜${endLabel}小節 / 全${song.measureCount}小節`}
          className="flex w-[68px] shrink-0 items-center justify-center border-r border-stone-300 bg-stone-100 px-1 text-center font-bold tabular-nums text-stone-700"
        >
          <span
            className={
              song.measureCount >= 100 ? 'text-[9px] leading-none' : 'text-[10px] leading-none'
            }
          >
            {startLabel}–{endLabel}/{song.measureCount}
          </span>
        </div>

        {/* Interactive song overview scrub track */}
        <div
          ref={trackRef}
          role="slider"
          aria-label="曲全体ミニマップ（タップまたはドラッグで移動）"
          aria-valuemin={1}
          aria-valuemax={song.measureCount}
          aria-valuenow={startLabel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          style={{ touchAction: 'none' }}
          className="relative flex-1 cursor-pointer overflow-hidden bg-stone-200/70"
        >
          {/* Subtle measure markers */}
          {markerMeasures.map((m) => (
            <div
              key={m}
              style={{ left: `${(m / song.measureCount) * 100}%` }}
              className="pointer-events-none absolute top-0 bottom-0 border-l border-stone-300/90 pl-0.5 text-[8px] leading-none font-semibold text-stone-500"
            >
              {m + 1}
            </div>
          ))}

          {/* Miniature note contour across entire song */}
          <svg
            viewBox={`0 0 ${totalTicks} 24`}
            preserveAspectRatio="none"
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full"
          >
            {song.tracks.leftHand.map((n) => (
              <rect
                key={`lh-${n.id}`}
                x={n.startStep}
                y={pitchToMinimapY(n.pitch)}
                width={Math.max(2, n.durationSteps)}
                height={2.2}
                rx={0.8}
                fill="#059669"
                opacity={0.72}
              />
            ))}
            {song.tracks.melody.map((n) => (
              <rect
                key={`rh-${n.id}`}
                x={n.startStep}
                y={pitchToMinimapY(n.pitch)}
                width={Math.max(2, n.durationSteps)}
                height={2.4}
                rx={0.8}
                fill="#2563eb"
                opacity={0.88}
              />
            ))}
          </svg>

          {/* Visible viewport highlight window */}
          <div
            aria-hidden="true"
            style={{ left: `${startPct}%`, width: `${widthPct}%` }}
            className="pointer-events-none absolute inset-y-0.5 rounded-xs border-2 border-stone-800 bg-white/45 shadow-xs"
          />

          {/* 60fps playhead indicator */}
          <div
            ref={playheadRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 z-10 w-0.5 bg-rose-500 shadow-[0_0_4px_rgba(244,63,94,0.8)]"
            style={{ opacity: 0, left: '0%' }}
          />
        </div>
      </div>
    );
  }
);
