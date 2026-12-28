import React, {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Lock, Unlock } from 'lucide-react';
import {
  LEFT_HAND_RANGE,
  MELODY_RANGE,
  UI_STEP_TICKS,
  getTicksPerMeasure,
  getTotalTicks,
  isBlackKey,
  keyPrefersFlats,
  midiToNoteName,
  midiToSolfegeJa,
} from '../music/pitchUtils';
import { computePlaybackAutoScrollLeft } from '../music/scoreBuilder';
import type { NoteDurationOption, NoteEvent, PartId, Song } from '../types/music';
import { SongMinimap, type SongMinimapHandle } from './SongMinimap';

export interface PianoRollGridHandle {
  setPlayheadStep: (
    step: number | null,
    options?: { autoFollow?: boolean }
  ) => void;
  scrollToMeasure: (measureFloat: number) => void;
}

interface PianoRollGridProps {
  song: Song;
  activePart: PartId;
  selectedDuration: NoteDurationOption;
  whiteKeysOnly: boolean;
  showSolfege: boolean;
  zoom: number;
  minZoom: number;
  maxZoom: number;
  onZoomChange: (nextZoom: number) => void;
  onAddNote: (part: PartId, pitch: number, startStep: number, durationSteps: number) => void;
  onUpdateNote: (
    part: PartId,
    noteId: string,
    patch: Partial<Pick<NoteEvent, 'pitch' | 'startStep' | 'durationSteps'>>
  ) => void;
  onDeleteNote: (part: PartId, noteId: string) => void;
  onPreviewPitch: (pitch: number, part: PartId) => void;
  onSeekStep: (step: number) => void;
  onHorizontalScrollMeasure?: (startMeasureFloat: number) => void;
  lockedMeasures?: ReadonlySet<number>;
  onToggleLockMeasure?: (measureIndex: number) => void;
}

const BASE_COL_WIDTH = 26; // Base px per 8th-note column at zoom = 1.0
const KEYBOARD_WIDTH = 68;
const RULER_HEIGHT = 28;

const FULL_MIN_PITCH = LEFT_HAND_RANGE.min; // 36 (C2)
const FULL_MAX_PITCH = MELODY_RANGE.max; // 96 (C7)

interface DragState {
  mode: 'move' | 'resize';
  noteId: string;
  pointerId: number;
  startClientX: number;
  startClientY: number;
  origPitch: number;
  origStartStep: number;
  origDurationSteps: number;
  previewPitch: number;
  previewStartStep: number;
  previewDurationSteps: number;
  hasDragged: boolean;
}

interface BackdropTapState {
  pointerId: number;
  startClientX: number;
  startClientY: number;
  startScrollLeft: number;
  startScrollTop: number;
}

interface PinchSession {
  initialDist: number;
  initialZoom: number;
  focalColFloat: number;
  focalRowFloat: number;
}

function getTouchDistance(t1: Touch, t2: Touch): number {
  return Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
}

export const PianoRollGrid = React.forwardRef<PianoRollGridHandle, PianoRollGridProps>(
  function PianoRollGrid(
    {
      song,
      activePart,
      selectedDuration,
      whiteKeysOnly,
      showSolfege,
      zoom,
      minZoom,
      maxZoom,
      onZoomChange,
      onAddNote,
      onUpdateNote,
      onDeleteNote,
      onPreviewPitch,
      onSeekStep,
      onHorizontalScrollMeasure,
      lockedMeasures,
      onToggleLockMeasure,
    },
    ref
  ) {
    const scrollContainerRef = useRef<HTMLDivElement | null>(null);
    const gridCanvasRef = useRef<HTMLDivElement | null>(null);
    const playheadRef = useRef<HTMLDivElement | null>(null);
    const minimapRef = useRef<SongMinimapHandle | null>(null);
    const backdropTapRef = useRef<BackdropTapState | null>(null);
    const pinchSessionRef = useRef<PinchSession | null>(null);
    const pendingScrollAnchorRef = useRef<{ left: number; top: number } | null>(null);
    const programmaticScrollUntilRef = useRef<number>(0);
    const lastScrollLeftRef = useRef<number>(0);
    const onHorizontalScrollMeasureRef = useRef(onHorizontalScrollMeasure);
    onHorizontalScrollMeasureRef.current = onHorizontalScrollMeasure;

    const [viewportRange, setViewportRange] = useState<{
      startMeasure: number;
      endMeasure: number;
    }>({ startMeasure: 0, endMeasure: 4 });

    const zoomRef = useRef<number>(zoom);
    zoomRef.current = zoom;
    const minZoomRef = useRef<number>(minZoom);
    minZoomRef.current = minZoom;
    const maxZoomRef = useRef<number>(maxZoom);
    maxZoomRef.current = maxZoom;
    const onZoomChangeRef = useRef(onZoomChange);
    onZoomChangeRef.current = onZoomChange;

    const clampZoom = useCallback(
      (z: number) =>
        Math.max(
          minZoomRef.current,
          Math.min(maxZoomRef.current, Math.round(z * 100) / 100)
        ),
      []
    );

    const [dragState, setDragState] = useState<DragState | null>(null);
    const dragStateRef = useRef<DragState | null>(null);
    dragStateRef.current = dragState;

    const ticksPerMeasure = getTicksPerMeasure(song.timeSignature);
    const totalTicks = getTotalTicks(song);
    const totalCols = Math.ceil(totalTicks / UI_STEP_TICKS);
    const colsPerMeasure = ticksPerMeasure / UI_STEP_TICKS;
    const colsPerBeat = 4 / UI_STEP_TICKS; // 2 columns per quarter beat

    const measuresWithAccompaniment = useMemo(() => {
      const set = new Set<number>();
      for (const n of song.tracks.leftHand) {
        const m = Math.floor(n.startStep / ticksPerMeasure);
        if (m >= 0 && m < song.measureCount) set.add(m);
      }
      const chords = song.arrangementMeta?.chordsByMeasure;
      if (chords) {
        for (let m = 0; m < song.measureCount; m++) {
          if (chords[m]?.trim()) set.add(m);
        }
      }
      return set;
    }, [song.tracks.leftHand, song.arrangementMeta?.chordsByMeasure, song.measureCount, ticksPerMeasure]);

    const colWidth = Math.max(13, Math.round(BASE_COL_WIDTH * zoom));
    const pxPerTick = colWidth / UI_STEP_TICKS;
    const isSixteenthMode = selectedDuration === 1;
    const snapTicks = isSixteenthMode ? 1 : UI_STEP_TICKS;
    const snapWidthPx = snapTicks * pxPerTick;
    const baseRowHeight = whiteKeysOnly ? 26 : 21;
    const rowHeight = Math.max(14, Math.round(baseRowHeight * zoom));
    const gridWidth = totalCols * colWidth;

    const usedBlackKeyStr = (() => {
      const used = new Set<number>();
      for (const n of song.tracks.melody) {
        if (isBlackKey(n.pitch)) used.add(n.pitch);
      }
      for (const n of song.tracks.leftHand) {
        if (isBlackKey(n.pitch)) used.add(n.pitch);
      }
      return Array.from(used)
        .sort((a, b) => a - b)
        .join(',');
    })();

    const usedBlackKeyPitches = useMemo(() => {
      const set = new Set<number>();
      if (!usedBlackKeyStr) return set;
      for (const part of usedBlackKeyStr.split(',')) {
        set.add(Number(part));
      }
      return set;
    }, [usedBlackKeyStr]);

    // Visible MIDI pitches sorted descending (high notes at top, low notes at bottom)
    const visiblePitches = useMemo(() => {
      const pitches: number[] = [];
      for (let p = FULL_MAX_PITCH; p >= FULL_MIN_PITCH; p--) {
        if (whiteKeysOnly && isBlackKey(p) && !usedBlackKeyPitches.has(p)) {
          continue;
        }
        pitches.push(p);
      }
      return pitches;
    }, [whiteKeysOnly, usedBlackKeyPitches]);

    const pitchToRowIndex = useMemo(() => {
      const map = new Map<number, number>();
      visiblePitches.forEach((p, idx) => map.set(p, idx));
      return map;
    }, [visiblePitches]);

    const pitchToRowIndexRef = useRef(pitchToRowIndex);
    pitchToRowIndexRef.current = pitchToRowIndex;
    const rowHeightRef = useRef(rowHeight);
    rowHeightRef.current = rowHeight;
    const colWidthRef = useRef(colWidth);
    colWidthRef.current = colWidth;
    const colsPerMeasureRef = useRef(colsPerMeasure);
    colsPerMeasureRef.current = colsPerMeasure;
    const songMeasureCountRef = useRef(song.measureCount);
    songMeasureCountRef.current = song.measureCount;
    const whiteKeysOnlyRef = useRef(whiteKeysOnly);
    whiteKeysOnlyRef.current = whiteKeysOnly;

    const gridHeight = visiblePitches.length * rowHeight;

    const syncViewportRangeState = useCallback(() => {
      const container = scrollContainerRef.current;
      const totalM = songMeasureCountRef.current;
      if (!container) return { startMeasure: 0, endMeasure: Math.min(totalM, 4) };
      const measureWidthPx = Math.max(
        1,
        colsPerMeasureRef.current * colWidthRef.current
      );
      const visibleWidthPx = Math.max(
        measureWidthPx * 0.5,
        container.clientWidth - KEYBOARD_WIDTH
      );
      const startMeasure = Math.max(
        0,
        Math.min(totalM, container.scrollLeft / measureWidthPx)
      );
      const endMeasure = Math.min(totalM, startMeasure + visibleWidthPx / measureWidthPx);
      setViewportRange((prev) =>
        Math.abs(prev.startMeasure - startMeasure) >= 0.02 ||
        Math.abs(prev.endMeasure - endMeasure) >= 0.02
          ? { startMeasure, endMeasure }
          : prev
      );
      return { startMeasure, endMeasure };
    }, []);

    useEffect(() => {
      syncViewportRangeState();
    }, [colWidth, colsPerMeasure, song.measureCount, syncViewportRangeState]);

    // Track horizontal scroll & container resize to update minimap + sync upper Grand Staff
    useEffect(() => {
      const container = scrollContainerRef.current;
      if (!container) return;
      let rafId = 0;

      const handleScroll = () => {
        const curLeft = container.scrollLeft;
        if (Math.abs(curLeft - lastScrollLeftRef.current) < 1) return;
        lastScrollLeftRef.current = curLeft;
        const isProgrammatic = performance.now() <= programmaticScrollUntilRef.current;
        if (rafId) window.cancelAnimationFrame(rafId);
        rafId = window.requestAnimationFrame(() => {
          rafId = 0;
          const { startMeasure } = syncViewportRangeState();
          if (!isProgrammatic) {
            onHorizontalScrollMeasureRef.current?.(startMeasure);
          }
        });
      };

      const observer = new ResizeObserver(() => {
        syncViewportRangeState();
      });
      observer.observe(container);
      container.addEventListener('scroll', handleScroll, { passive: true });
      syncViewportRangeState();

      return () => {
        if (rafId) window.cancelAnimationFrame(rafId);
        observer.disconnect();
        container.removeEventListener('scroll', handleScroll);
      };
    }, [syncViewportRangeState]);

    // Apply preserved scroll anchor immediately after a zoom render
    useLayoutEffect(() => {
      const anchor = pendingScrollAnchorRef.current;
      const container = scrollContainerRef.current;
      if (!anchor || !container) return;
      pendingScrollAnchorRef.current = null;
      container.scrollLeft = anchor.left;
      container.scrollTop = anchor.top;
    }, [colWidth, rowHeight]);

    const applyZoomAroundClientPoint = useCallback(
      (nextZoomRaw: number, clientX?: number, clientY?: number) => {
        const nextZoom = clampZoom(nextZoomRaw);
        const currentZoom = zoomRef.current;
        if (Math.abs(nextZoom - currentZoom) < 0.001) return;

        const container = scrollContainerRef.current;
        if (container) {
          const rect = container.getBoundingClientRect();
          const cx =
            clientX ??
            rect.left + KEYBOARD_WIDTH + (rect.width - KEYBOARD_WIDTH) / 2;
          const cy =
            clientY ??
            rect.top + RULER_HEIGHT + (rect.height - RULER_HEIGHT) / 2;

          const offsetX = Math.max(0, cx - rect.left - KEYBOARD_WIDTH);
          const offsetY = Math.max(0, cy - rect.top - RULER_HEIGHT);

          const curColW = colWidthRef.current;
          const curRowH = rowHeightRef.current;
          const focalColFloat = (container.scrollLeft + offsetX) / curColW;
          const focalRowFloat = (container.scrollTop + offsetY) / curRowH;

          const nextColW = Math.max(13, Math.round(BASE_COL_WIDTH * nextZoom));
          const nextBaseRow = whiteKeysOnlyRef.current ? 26 : 21;
          const nextRowH = Math.max(14, Math.round(nextBaseRow * nextZoom));

          pendingScrollAnchorRef.current = {
            left: Math.max(0, focalColFloat * nextColW - offsetX),
            top: Math.max(0, focalRowFloat * nextRowH - offsetY),
          };
        }

        onZoomChangeRef.current(nextZoom);
      },
      [clampZoom]
    );

    // Attach non-passive touch/gesture/wheel listeners for smooth iPad pinch & trackpad zoom
    useEffect(() => {
      const container = scrollContainerRef.current;
      if (!container) return;

      const handleTouchStart = (e: TouchEvent) => {
        if (e.touches.length === 2) {
          backdropTapRef.current = null;
          const t1 = e.touches[0];
          const t2 = e.touches[1];
          const dist = getTouchDistance(t1, t2);
          if (dist < 4) return;

          const rect = container.getBoundingClientRect();
          const midX = (t1.clientX + t2.clientX) / 2;
          const midY = (t1.clientY + t2.clientY) / 2;
          const offsetX = Math.max(0, midX - rect.left - KEYBOARD_WIDTH);
          const offsetY = Math.max(0, midY - rect.top - RULER_HEIGHT);

          pinchSessionRef.current = {
            initialDist: dist,
            initialZoom: zoomRef.current,
            focalColFloat: (container.scrollLeft + offsetX) / colWidthRef.current,
            focalRowFloat: (container.scrollTop + offsetY) / rowHeightRef.current,
          };
        }
      };

      const handleTouchMove = (e: TouchEvent) => {
        if (e.touches.length === 2 && pinchSessionRef.current) {
          e.preventDefault();
          backdropTapRef.current = null;

          const t1 = e.touches[0];
          const t2 = e.touches[1];
          const dist = getTouchDistance(t1, t2);
          const session = pinchSessionRef.current;
          const nextZoom = clampZoom(
            session.initialZoom * (dist / session.initialDist)
          );

          const rect = container.getBoundingClientRect();
          const midX = (t1.clientX + t2.clientX) / 2;
          const midY = (t1.clientY + t2.clientY) / 2;
          const offsetX = Math.max(0, midX - rect.left - KEYBOARD_WIDTH);
          const offsetY = Math.max(0, midY - rect.top - RULER_HEIGHT);

          const nextColW = Math.max(13, Math.round(BASE_COL_WIDTH * nextZoom));
          const nextBaseRow = whiteKeysOnlyRef.current ? 26 : 21;
          const nextRowH = Math.max(14, Math.round(nextBaseRow * nextZoom));

          pendingScrollAnchorRef.current = {
            left: Math.max(0, session.focalColFloat * nextColW - offsetX),
            top: Math.max(0, session.focalRowFloat * nextRowH - offsetY),
          };
          onZoomChangeRef.current(nextZoom);
        }
      };

      const handleTouchEnd = (e: TouchEvent) => {
        if (e.touches.length < 2) {
          pinchSessionRef.current = null;
        }
      };

      const handleGesturePrevent = (e: Event) => {
        e.preventDefault();
      };

      const handleWheel = (e: WheelEvent) => {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        const nextZoom = zoomRef.current * Math.exp(-e.deltaY * 0.006);
        applyZoomAroundClientPoint(nextZoom, e.clientX, e.clientY);
      };

      container.addEventListener('touchstart', handleTouchStart, { passive: true });
      container.addEventListener('touchmove', handleTouchMove, { passive: false });
      container.addEventListener('touchend', handleTouchEnd, { passive: true });
      container.addEventListener('touchcancel', handleTouchEnd, { passive: true });
      container.addEventListener('gesturestart', handleGesturePrevent, { passive: false });
      container.addEventListener('gesturechange', handleGesturePrevent, { passive: false });
      container.addEventListener('wheel', handleWheel, { passive: false });

      return () => {
        container.removeEventListener('touchstart', handleTouchStart);
        container.removeEventListener('touchmove', handleTouchMove);
        container.removeEventListener('touchend', handleTouchEnd);
        container.removeEventListener('touchcancel', handleTouchEnd);
        container.removeEventListener('gesturestart', handleGesturePrevent);
        container.removeEventListener('gesturechange', handleGesturePrevent);
        container.removeEventListener('wheel', handleWheel);
      };
    }, [applyZoomAroundClientPoint, clampZoom]);

    // Expose zero-re-render 60fps playhead positioning & external horizontal scroll sync
    useImperativeHandle(
      ref,
      () => ({
        setPlayheadStep: (
          step: number | null,
          options?: { autoFollow?: boolean }
        ) => {
          minimapRef.current?.setPlayheadStep(step);
          const el = playheadRef.current;
          if (!el) return;
          if (step === null) {
            el.style.opacity = '0';
            return;
          }
          const x = Math.max(0, Math.min(gridWidth, step * pxPerTick));
          el.style.opacity = '1';
          el.style.transform = `translate3d(${x}px, 0, 0)`;

          if (options?.autoFollow) {
            const container = scrollContainerRef.current;
            if (!container) return;
            const visibleWidthPx = Math.max(
              1,
              container.clientWidth - KEYBOARD_WIDTH
            );
            const maxScrollLeftPx = Math.max(
              0,
              container.scrollWidth - container.clientWidth
            );
            const nextLeft = computePlaybackAutoScrollLeft({
              playheadPx: x,
              currentScrollLeft: container.scrollLeft,
              visibleWidthPx,
              maxScrollLeftPx,
            });
            if (nextLeft !== null) {
              programmaticScrollUntilRef.current = performance.now() + 200;
              lastScrollLeftRef.current = nextLeft;
              container.scrollLeft = nextLeft;
              syncViewportRangeState();
              const measureWidthPx = Math.max(
                1,
                colsPerMeasureRef.current * colWidthRef.current
              );
              onHorizontalScrollMeasureRef.current?.(nextLeft / measureWidthPx);
            }
          }
        },
        scrollToMeasure: (measureFloat: number) => {
          const container = scrollContainerRef.current;
          if (!container) return;
          const measureWidthPx = colsPerMeasureRef.current * colWidthRef.current;
          const maxScrollLeft = Math.max(
            0,
            container.scrollWidth - container.clientWidth
          );
          const nextLeft = Math.max(
            0,
            Math.min(maxScrollLeft, measureFloat * measureWidthPx)
          );
          programmaticScrollUntilRef.current = performance.now() + 140;
          lastScrollLeftRef.current = nextLeft;
          container.scrollLeft = nextLeft;
          syncViewportRangeState();
        },
      }),
      [gridWidth, pxPerTick, syncViewportRangeState]
    );

    const handleMinimapJump = useCallback(
      (centerMeasureFloat: number) => {
        const container = scrollContainerRef.current;
        if (!container) return;
        const measureWidthPx = colsPerMeasure * colWidth;
        const visibleMeasures = Math.max(
          0.5,
          (container.clientWidth - KEYBOARD_WIDTH) / measureWidthPx
        );
        const maxStart = Math.max(0, song.measureCount - visibleMeasures);
        const targetStart = Math.max(
          0,
          Math.min(maxStart, centerMeasureFloat - visibleMeasures / 2)
        );
        const nextLeft = targetStart * measureWidthPx;
        programmaticScrollUntilRef.current = performance.now() + 140;
        lastScrollLeftRef.current = nextLeft;
        container.scrollLeft = nextLeft;
        syncViewportRangeState();
        onHorizontalScrollMeasureRef.current?.(targetStart);
      },
      [colWidth, colsPerMeasure, song.measureCount, syncViewportRangeState]
    );

    // Center scroll vertically ONLY when switching parts or toggling whiteKeysOnly (never on zoom or note edits)
    useEffect(() => {
      const container = scrollContainerRef.current;
      if (!container) return;
      const targetMidi = activePart === 'melody' ? 67 : 48; // G4 for right hand, C3 for left hand
      const rowIdx = pitchToRowIndexRef.current.get(targetMidi);
      if (rowIdx === undefined) return;
      const currentRowHeight = rowHeightRef.current;
      const targetCenterY = rowIdx * currentRowHeight + RULER_HEIGHT;
      const desiredTop = Math.max(0, targetCenterY - container.clientHeight / 2);
      container.scrollTo({ top: desiredTop, behavior: 'smooth' });
    }, [activePart, whiteKeysOnly]);

    const activeNotes = activePart === 'melody' ? song.tracks.melody : song.tracks.leftHand;
    const ghostNotes = activePart === 'melody' ? song.tracks.leftHand : song.tracks.melody;
    const ghostPart: PartId = activePart === 'melody' ? 'leftHand' : 'melody';

    const handleBackdropPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      if (dragStateRef.current || pinchSessionRef.current || !e.isPrimary) return;
      const container = scrollContainerRef.current;
      backdropTapRef.current = {
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startScrollLeft: container?.scrollLeft ?? 0,
        startScrollTop: container?.scrollTop ?? 0,
      };
    };

    const handleBackdropPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
      const tap = backdropTapRef.current;
      backdropTapRef.current = null;
      if (!tap || tap.pointerId !== e.pointerId || pinchSessionRef.current) return;

      const container = scrollContainerRef.current;
      const moveDist = Math.hypot(
        e.clientX - tap.startClientX,
        e.clientY - tap.startClientY
      );
      const scrollDelta = Math.hypot(
        (container?.scrollLeft ?? 0) - tap.startScrollLeft,
        (container?.scrollTop ?? 0) - tap.startScrollTop
      );

      // Ignore scroll or pinch gestures
      if (moveDist > 10 || scrollDelta > 6) return;

      const canvas = gridCanvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const localX = e.clientX - rect.left;
      const localY = e.clientY - rect.top;

      if (localX < 0 || localY < 0 || localX >= gridWidth || localY >= gridHeight) {
        return;
      }

      const maxSnapIndex = Math.max(0, Math.floor(totalTicks / snapTicks) - 1);
      const snapIndex = Math.max(
        0,
        Math.min(maxSnapIndex, Math.floor(localX / snapWidthPx))
      );
      const rowIndex = Math.max(
        0,
        Math.min(visiblePitches.length - 1, Math.floor(localY / rowHeight))
      );

      const pitch = visiblePitches[rowIndex];
      const startStep = snapIndex * snapTicks;
      const maxAvailable = totalTicks - startStep;
      if (maxAvailable <= 0) return;

      const durationSteps = Math.min(selectedDuration, maxAvailable);
      onAddNote(activePart, pitch, startStep, durationSteps);
      onPreviewPitch(pitch, activePart);
    };

    const handleNoteBodyPointerDown = (
      e: React.PointerEvent<HTMLDivElement>,
      note: NoteEvent
    ) => {
      if (pinchSessionRef.current || !e.isPrimary) return;
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragState({
        mode: 'move',
        noteId: note.id,
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origPitch: note.pitch,
        origStartStep: note.startStep,
        origDurationSteps: note.durationSteps,
        previewPitch: note.pitch,
        previewStartStep: note.startStep,
        previewDurationSteps: note.durationSteps,
        hasDragged: false,
      });
    };

    const handleNoteResizePointerDown = (
      e: React.PointerEvent<HTMLDivElement>,
      note: NoteEvent
    ) => {
      if (pinchSessionRef.current || !e.isPrimary) return;
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragState({
        mode: 'resize',
        noteId: note.id,
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origPitch: note.pitch,
        origStartStep: note.startStep,
        origDurationSteps: note.durationSteps,
        previewPitch: note.pitch,
        previewStartStep: note.startStep,
        previewDurationSteps: note.durationSteps,
        hasDragged: true,
      });
    };

    const handleNotePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      if (pinchSessionRef.current) {
        setDragState(null);
        return;
      }
      const ds = dragStateRef.current;
      if (!ds || ds.pointerId !== e.pointerId) return;

      const dx = e.clientX - ds.startClientX;
      const dy = e.clientY - ds.startClientY;

      const editSnapTicks =
        isSixteenthMode ||
        ds.origStartStep % 2 === 1 ||
        ds.origDurationSteps % 2 === 1
          ? 1
          : UI_STEP_TICKS;
      const editSnapWidthPx = editSnapTicks * pxPerTick;

      if (ds.mode === 'move') {
        if (!ds.hasDragged && Math.hypot(dx, dy) < 8) {
          return;
        }
        const deltaSteps = Math.round(dx / editSnapWidthPx) * editSnapTicks;
        const deltaRows = Math.round(dy / rowHeight);

        const nextStartStep = Math.max(
          0,
          Math.min(
            totalTicks - ds.origDurationSteps,
            ds.origStartStep + deltaSteps
          )
        );

        const origRow = pitchToRowIndex.get(ds.origPitch) ?? 0;
        const nextRow = Math.max(0, Math.min(visiblePitches.length - 1, origRow + deltaRows));
        const nextPitch = visiblePitches[nextRow];

        if (nextPitch !== ds.previewPitch) {
          onPreviewPitch(nextPitch, activePart);
        }

        setDragState({
          ...ds,
          hasDragged: true,
          previewPitch: nextPitch,
          previewStartStep: nextStartStep,
        });
      } else {
        const deltaSteps = Math.round(dx / editSnapWidthPx) * editSnapTicks;
        const maxDur = totalTicks - ds.origStartStep;
        const nextDuration = Math.max(
          editSnapTicks,
          Math.min(maxDur, ds.origDurationSteps + deltaSteps)
        );
        setDragState({
          ...ds,
          previewDurationSteps: nextDuration,
        });
      }
    };

    const handleNotePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
      const ds = dragStateRef.current;
      if (!ds || ds.pointerId !== e.pointerId) return;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }

      setDragState(null);

      if (ds.mode === 'move' && !ds.hasDragged) {
        onDeleteNote(activePart, ds.noteId);
        return;
      }

      if (ds.mode === 'move') {
        if (ds.previewPitch !== ds.origPitch || ds.previewStartStep !== ds.origStartStep) {
          onUpdateNote(activePart, ds.noteId, {
            pitch: ds.previewPitch,
            startStep: ds.previewStartStep,
          });
        }
      } else {
        if (ds.previewDurationSteps !== ds.origDurationSteps) {
          onUpdateNote(activePart, ds.noteId, {
            durationSteps: ds.previewDurationSteps,
          });
        }
      }
    };

    const handleNotePointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
      const ds = dragStateRef.current;
      if (ds && ds.pointerId === e.pointerId) {
        setDragState(null);
      }
    };

    const handleRulerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const localX = e.clientX - rect.left;
      const col = Math.max(0, Math.min(totalCols - 1, Math.floor(localX / colWidth)));
      onSeekStep(col * UI_STEP_TICKS);
    };

    const defaultAccidental = keyPrefersFlats(song.keySignature) ? 'flat' : undefined;

    const formatNoteLabel = (note: NoteEvent, pitchOverride?: number) => {
      const pitch = pitchOverride ?? note.pitch;
      const acc = note.accidental ?? defaultAccidental;
      return showSolfege
        ? midiToSolfegeJa(pitch, acc)
        : midiToNoteName(pitch, acc);
    };

    const activeAccentClasses =
      activePart === 'melody'
        ? 'bg-blue-600 border-blue-700 text-white shadow-sm'
        : 'bg-emerald-600 border-emerald-700 text-white shadow-sm';

    const ghostClasses =
      ghostPart === 'leftHand'
        ? 'bg-emerald-500/20 border-emerald-500/35 text-emerald-900/70'
        : 'bg-blue-500/20 border-blue-500/35 text-blue-900/70';

    const zoomPercent = Math.round(zoom * 100);
    const pillTextClass =
      rowHeight >= 30 ? 'text-xs' : rowHeight <= 16 ? 'text-[9px]' : 'text-[10px]';
    const pillVerticalPad = rowHeight <= 15 ? 1 : 2;
    const pillHeight = Math.max(10, rowHeight - pillVerticalPad * 2);

    return (
      <div className="no-select relative flex min-h-0 flex-1 flex-col bg-stone-100">
        {/* Scrollable 2D container with sticky ruler (top) and sticky piano keys (left) */}
        <div
          ref={scrollContainerRef}
          className="piano-scroll relative flex-1 overflow-auto overscroll-contain"
        >
          <div
            className="relative"
            style={{
              width: KEYBOARD_WIDTH + gridWidth,
              height: RULER_HEIGHT + gridHeight,
            }}
          >
            {/* Top-left corner spacer */}
            <div
              className="sticky top-0 left-0 z-30 flex items-center justify-center border-r border-b-2 border-stone-800 bg-stone-800 text-[10px] font-bold text-stone-200"
              style={{ width: KEYBOARD_WIDTH, height: RULER_HEIGHT }}
            >
              鍵盤
            </div>

            {/* Sticky Top Measure & Beat Ruler */}
            <div
              onPointerDown={handleRulerPointerDown}
              className="sticky top-0 z-20 flex cursor-pointer border-b-2 border-stone-800 bg-stone-700/95 shadow-[0_2px_4px_rgba(0,0,0,0.12)] backdrop-blur-xs"
              style={{
                marginLeft: KEYBOARD_WIDTH,
                marginTop: -RULER_HEIGHT,
                width: gridWidth,
                height: RULER_HEIGHT,
              }}
            >
              {Array.from({ length: song.measureCount }, (_, mIdx) => {
                const isLocked = Boolean(lockedMeasures?.has(mIdx));
                const showLockButton =
                  Boolean(onToggleLockMeasure) &&
                  (isLocked || measuresWithAccompaniment.has(mIdx));

                return (
                  <div
                    key={mIdx}
                    className={`relative flex shrink-0 items-center justify-between border-r-2 border-stone-500/90 pl-1.5 pr-1 text-[11px] font-bold text-white ${
                      isLocked
                        ? 'bg-amber-900/55'
                        : mIdx % 2 === 1
                          ? 'bg-stone-800/45'
                          : ''
                    }`}
                    style={{ width: colsPerMeasure * colWidth, height: RULER_HEIGHT }}
                  >
                    <span className="truncate">{mIdx + 1}小節</span>
                    {showLockButton && (
                      <button
                        type="button"
                        aria-pressed={isLocked}
                        aria-label={
                          isLocked
                            ? `${mIdx + 1}小節の左手とコードの固定を解除`
                            : `${mIdx + 1}小節の左手とコードを固定`
                        }
                        title={
                          isLocked
                            ? '固定中（タップで解除）'
                            : 'タップでこの小節の左手伴奏とコードを固定'
                        }
                        onPointerDown={(e) => {
                          e.stopPropagation();
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleLockMeasure?.(mIdx);
                        }}
                        className={`relative z-10 flex h-5 w-5 shrink-0 items-center justify-center rounded-md transition active:scale-90 ${
                          isLocked
                            ? 'bg-amber-400 text-stone-950 shadow-2xs hover:bg-amber-300'
                            : 'bg-stone-600/80 text-stone-200 hover:bg-stone-500 hover:text-white'
                        }`}
                      >
                        {isLocked ? (
                          <Lock className="h-3 w-3" />
                        ) : (
                          <Unlock className="h-3 w-3" />
                        )}
                      </button>
                    )}
                    {/* Beat ticks */}
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 flex h-1.5">
                      {Array.from({ length: song.timeSignature.numerator }, (_, bIdx) => (
                        <div
                          key={bIdx}
                          className="flex-1 border-l border-stone-500/70 pl-0.5 text-[8px] leading-none font-semibold text-stone-300 first:border-l-0"
                        >
                          {bIdx > 0 ? bIdx + 1 : ''}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Sticky Left Piano Keyboard */}
            <div
              className="sticky left-0 z-20 border-r border-stone-300 bg-white shadow-[2px_0_6px_rgba(0,0,0,0.04)]"
              style={{ width: KEYBOARD_WIDTH, height: gridHeight }}
            >
              {visiblePitches.map((pitch) => {
                const black = isBlackKey(pitch);
                const isC = pitch % 12 === 0;
                const isMiddleC = pitch === 60;
                const octave = Math.floor(pitch / 12) - 1;
                const solfege = midiToSolfegeJa(pitch, defaultAccidental);
                const noteName = midiToNoteName(pitch, defaultAccidental);

                return (
                  <button
                    key={pitch}
                    type="button"
                    onPointerDown={() => onPreviewPitch(pitch, activePart)}
                    className={`flex w-full items-center justify-between border-b px-1.5 text-left transition active:brightness-95 ${
                      black
                        ? 'border-slate-700 bg-slate-700 text-slate-100'
                        : isMiddleC
                          ? 'border-stone-200 bg-amber-50 text-stone-900'
                          : 'border-stone-200 bg-white text-stone-800 hover:bg-stone-50'
                    }`}
                    style={{ height: rowHeight }}
                  >
                    <span
                      className={`flex items-center gap-0.5 truncate leading-none font-bold ${
                        rowHeight >= 30
                          ? 'text-xs'
                          : rowHeight <= 16
                            ? 'text-[9px]'
                            : 'text-[10px]'
                      }`}
                    >
                      <span>{showSolfege ? solfege : noteName}</span>
                      {whiteKeysOnly && black && (
                        <span className="rounded-sm bg-amber-400 px-0.5 text-[8px] leading-none font-bold text-slate-900">
                          使用
                        </span>
                      )}
                    </span>
                    <span
                      className={`text-[9px] leading-none font-semibold ${
                        black
                          ? 'text-slate-300'
                          : isMiddleC
                            ? 'text-amber-700'
                            : isC
                              ? 'text-stone-600'
                              : 'text-stone-400'
                      }`}
                    >
                      {isC ? `C${octave}` : showSolfege ? noteName : ''}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Interactive Grid Canvas */}
            <div
              ref={gridCanvasRef}
              onPointerDown={handleBackdropPointerDown}
              onPointerUp={handleBackdropPointerUp}
              onPointerCancel={() => {
                backdropTapRef.current = null;
              }}
              className="relative"
              style={{
                marginLeft: KEYBOARD_WIDTH,
                marginTop: -gridHeight,
                width: gridWidth,
                height: gridHeight,
                touchAction: 'pan-x pan-y',
              }}
            >
              {/* Row Backgrounds */}
              <div className="pointer-events-none absolute inset-0">
                {visiblePitches.map((pitch) => {
                  const black = isBlackKey(pitch);
                  const isC = pitch % 12 === 0;
                  const isMiddleC = pitch === 60;
                  return (
                    <div
                      key={pitch}
                      className={`w-full border-b ${
                        black
                          ? 'border-stone-200/80 bg-stone-200/55'
                          : isMiddleC
                            ? 'border-amber-200/80 bg-amber-50/70'
                            : isC
                              ? 'border-stone-200 bg-stone-50/90'
                              : 'border-stone-200/70 bg-white'
                      }`}
                      style={{ height: rowHeight }}
                    />
                  );
                })}
              </div>

              {/* Vertical Column / Beat / Measure Lines (pure CSS gradients for 128-measure performance) */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  backgroundImage: [
                    `repeating-linear-gradient(to right, rgba(168,162,158,0.85) 0, rgba(168,162,158,0.85) 2px, transparent 2px, transparent ${colsPerMeasure * colWidth}px)`,
                    `repeating-linear-gradient(to right, rgba(214,211,209,0.85) 0, rgba(214,211,209,0.85) 1px, transparent 1px, transparent ${colsPerBeat * colWidth}px)`,
                    `repeating-linear-gradient(to right, rgba(231,229,228,0.75) 0, rgba(231,229,228,0.75) 1px, transparent 1px, transparent ${colWidth}px)`,
                    ...(isSixteenthMode
                      ? [
                          `repeating-linear-gradient(to right, rgba(59,130,246,0.18) 0, rgba(59,130,246,0.18) 1px, transparent 1px, transparent ${pxPerTick}px)`,
                        ]
                      : []),
                  ].join(', '),
                }}
              />

              {/* Ghost Notes (inactive track) */}
              {ghostNotes.map((note) => {
                const rowIdx = pitchToRowIndex.get(note.pitch);
                if (rowIdx === undefined) return null;
                const ghostW = Math.max(11, note.durationSteps * pxPerTick - 2);
                return (
                  <div
                    key={`ghost-${note.id}`}
                    className={`pointer-events-none absolute flex items-center rounded-sm border px-1 text-[9px] leading-none font-semibold ${ghostClasses}`}
                    style={{
                      left: note.startStep * pxPerTick + 1,
                      top: rowIdx * rowHeight + pillVerticalPad,
                      width: ghostW,
                      height: pillHeight,
                    }}
                  >
                    {ghostW >= 18 && (
                      <span className="truncate">{formatNoteLabel(note)}</span>
                    )}
                  </div>
                );
              })}

              {/* Active Track Notes */}
              {activeNotes.map((note) => {
                const isDraggingThis = dragState?.noteId === note.id;
                const displayPitch = isDraggingThis ? dragState.previewPitch : note.pitch;
                const displayStartStep = isDraggingThis
                  ? dragState.previewStartStep
                  : note.startStep;
                const displayDuration = isDraggingThis
                  ? dragState.previewDurationSteps
                  : note.durationSteps;

                const rowIdx = pitchToRowIndex.get(displayPitch);
                if (rowIdx === undefined) return null;

                const widthPx = Math.max(10, displayDuration * pxPerTick - 2);
                const showLabelInside = widthPx >= 24;
                const showResizeHandle = widthPx >= 18;

                return (
                  <div
                    key={note.id}
                    onPointerDown={(e) => handleNoteBodyPointerDown(e, note)}
                    onPointerMove={handleNotePointerMove}
                    onPointerUp={handleNotePointerUp}
                    onPointerCancel={handleNotePointerCancel}
                    style={{
                      left: displayStartStep * pxPerTick + 1,
                      top: rowIdx * rowHeight + pillVerticalPad,
                      width: widthPx,
                      height: pillHeight,
                      touchAction: 'none',
                    }}
                    className={`absolute z-10 flex cursor-grab items-center rounded-md border select-none active:cursor-grabbing ${
                      showLabelInside
                        ? 'justify-between pr-0.5 pl-1.5'
                        : 'justify-center px-0.5'
                    } ${activeAccentClasses} ${
                      isDraggingThis ? 'z-20 ring-2 ring-amber-300 brightness-110' : ''
                    }`}
                  >
                    {showLabelInside ? (
                      <span
                        className={`pointer-events-none truncate leading-none font-bold ${pillTextClass}`}
                      >
                        {formatNoteLabel(note, displayPitch)}
                      </span>
                    ) : (
                      <span />
                    )}

                    {/* Right-edge resize handle (hidden on very narrow 16th-note pills so taps delete cleanly) */}
                    {showResizeHandle && (
                      <div
                        onPointerDown={(e) => handleNoteResizePointerDown(e, note)}
                        onPointerMove={handleNotePointerMove}
                        onPointerUp={handleNotePointerUp}
                        onPointerCancel={handleNotePointerCancel}
                        style={{ touchAction: 'none' }}
                        aria-label="音の長さを変更"
                        className="flex h-full w-3.5 shrink-0 cursor-ew-resize items-center justify-end pr-0.5"
                      >
                        <span className="h-2.5 w-0.5 rounded-full bg-white/70" />
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Playhead vertical cursor */}
              <div
                ref={playheadRef}
                className="pointer-events-none absolute top-0 bottom-0 z-20 w-0.5 bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.65)]"
                style={{ opacity: 0, willChange: 'transform' }}
              />
            </div>
          </div>
        </div>

        {/* Song Overview Minimap (visible location + fast tap/drag jump) */}
        <SongMinimap
          ref={minimapRef}
          song={song}
          visibleStartMeasure={viewportRange.startMeasure}
          visibleEndMeasure={viewportRange.endMeasure}
          onJumpToMeasure={handleMinimapJump}
        />

        {/* Helpful bottom hint bar + compact zoom indicator/controls */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-stone-200 bg-white px-2.5 py-1 text-[11px] text-stone-500 sm:px-3">
          <span className="truncate">
            💡 <strong>タップ</strong>で入力/消去 ／ <strong>ドラッグ</strong>で移動 ／{' '}
            <strong>右端</strong>で長さ変更 ／ <strong>ピンチ</strong>で拡大縮小
          </span>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => applyZoomAroundClientPoint(zoom - 0.2)}
              disabled={zoom <= minZoom}
              aria-label="画面を縮小"
              className="flex h-5 w-5 items-center justify-center rounded border border-stone-200 bg-stone-50 text-xs font-bold text-stone-700 hover:bg-stone-100 disabled:opacity-35"
            >
              −
            </button>
            <button
              type="button"
              onClick={() => applyZoomAroundClientPoint(1.0)}
              aria-label="拡大率をリセット"
              title="クリックで100%に戻す"
              className="min-w-[42px] rounded px-1 py-0.5 text-center text-[10px] font-bold tabular-nums text-stone-700 hover:bg-stone-100"
            >
              {zoomPercent}%
            </button>
            <button
              type="button"
              onClick={() => applyZoomAroundClientPoint(zoom + 0.2)}
              disabled={zoom >= maxZoom}
              aria-label="画面を拡大"
              className="flex h-5 w-5 items-center justify-center rounded border border-stone-200 bg-stone-50 text-xs font-bold text-stone-700 hover:bg-stone-100 disabled:opacity-35"
            >
              ＋
            </button>
          </div>
        </div>
      </div>
    );
  }
);
