import React, {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { BookOpen } from 'lucide-react';
import {
  Accidental,
  BarlineType,
  Beam,
  Dot,
  Formatter,
  Renderer,
  Stave,
  StaveConnector,
  StaveNote,
  StaveTie,
  Voice,
} from 'vexflow';
import {
  KEY_SIGNATURE_OPTIONS,
  getKeySignatureOption,
  midiToVexKey,
} from '../music/pitchUtils';
import {
  buildGrandStaffScore,
  computeStandScoreLines,
  type ScoreItem,
  type ScoreLineSpec,
  type ScoreMeasure,
  type StandMeasuresPerLine,
} from '../music/scoreBuilder';
import type { ChordSlotScope } from '../music/leftHandArranger';
import type { KeySignatureId, NoteEvent, PartId, Song } from '../types/music';

export interface GrandStaffViewHandle {
  setPlayheadStep: (step: number | null) => void;
  scrollToStart: () => void;
  scrollToMeasure: (measureFloat: number) => void;
}

export interface ChordTapPayload {
  measureIndex: number;
  scope: ChordSlotScope;
  chordName: string;
  anchorRect: { left: number; top: number; bottom: number; width: number };
}

const COMPACT_SCORE_HEIGHT = 222;
const COMPACT_CHUNK_SIZE = 8;

interface GrandStaffViewProps {
  song: Song;
  isStandMode: boolean;
  onEnterStandMode: () => void;
  measuresPerLine: StandMeasuresPerLine;
  showChords: boolean;
  onToggleShowChords: () => void;
  onChangeKeySignature: (key: KeySignatureId) => void;
  zoom: number;
  onZoomChange: (nextZoom: number) => void;
  onHorizontalScrollMeasure?: (startMeasureFloat: number) => void;
  onChordTap?: (payload: ChordTapPayload) => void;
}

interface RenderedNoteRef {
  el: SVGElement;
  startStep: number;
  endStep: number;
  part: PartId;
  measureX: number;
  lineEl?: HTMLElement;
}

interface BuiltMeasureEntry {
  item: ScoreItem;
  staveNote: StaveNote;
}

interface CompactChunkCacheEntry {
  signature: string;
  el: HTMLDivElement;
  svg: SVGSVGElement | null;
  width: number;
  height: number;
  notes: RenderedNoteRef[];
}

function createVexNotesForItems(
  items: ScoreItem[],
  clef: 'treble' | 'bass',
  noteById: Map<string, NoteEvent>,
  keySignature: KeySignatureId
): BuiltMeasureEntry[] {
  return items.map((item) => {
    if (item.kind === 'rest') {
      const restNote = new StaveNote({
        keys: [clef === 'treble' ? 'b/4' : 'd/3'],
        duration: `${item.vexDuration}r`,
        dots: item.dots,
        clef,
      });
      if (item.dots > 0) {
        Dot.buildAndAttach([restNote], { all: true });
      }
      return { item, staveNote: restNote };
    }

    const keys = item.pitches.map((pitch, idx) => {
      const sourceNote = noteById.get(item.sourceNoteIds[idx]);
      return midiToVexKey(pitch, sourceNote?.accidental, keySignature).key;
    });

    const staveNote = new StaveNote({
      keys,
      duration: item.vexDuration,
      dots: item.dots,
      clef,
      auto_stem: true,
    });

    if (item.dots > 0) {
      Dot.buildAndAttach([staveNote], { all: true });
    }

    item.displayAccidentals.forEach((acc, idx) => {
      if (acc) {
        staveNote.addModifier(new Accidental(acc), idx);
      }
    });

    return { item, staveNote };
  });
}

function drawTiesBetweenEntries(
  prevEntry: BuiltMeasureEntry,
  nextEntry: BuiltMeasureEntry,
  context: ReturnType<Renderer['getContext']>
): void {
  if (prevEntry.item.kind !== 'note' || nextEntry.item.kind !== 'note') return;
  if (prevEntry.item.tiedToNextPitches.length === 0) return;

  const firstIndices: number[] = [];
  const lastIndices: number[] = [];

  for (const pitch of prevEntry.item.tiedToNextPitches) {
    if (!nextEntry.item.tiedFromPrevPitches.includes(pitch)) continue;
    const fIdx = prevEntry.item.pitches.indexOf(pitch);
    const lIdx = nextEntry.item.pitches.indexOf(pitch);
    if (fIdx !== -1 && lIdx !== -1) {
      firstIndices.push(fIdx);
      lastIndices.push(lIdx);
    }
  }

  if (firstIndices.length > 0) {
    try {
      new StaveTie({
        first_note: prevEntry.staveNote,
        last_note: nextEntry.staveNote,
        first_indices: firstIndices,
        last_indices: lastIndices,
      })
        .setContext(context)
        .draw();
    } catch {
      // Skip malformed partial tie safely
    }
  }
}

interface RenderSystemParams {
  container: HTMLDivElement;
  line: ScoreLineSpec;
  totalMeasures: number;
  leftMargin: number;
  topMargin: number;
  staveGap: number;
  svgWidth: number;
  svgHeight: number;
  song: Song;
  scoreMeasures: ScoreMeasure[];
  noteById: Map<string, NoteEvent>;
  showChords: boolean;
  hasKeyAccidentals: boolean;
  renderedNotes: RenderedNoteRef[];
  lineEl?: HTMLElement;
  showStartChrome?: boolean;
  suppressEndBarline?: boolean;
  globalOffsetBase?: number;
  interactiveChords?: boolean;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function appendInteractiveChordBadge(
  svg: SVGSVGElement | null,
  x: number,
  baselineY: number,
  measureIndex: number,
  scope: ChordSlotScope,
  label: string
): void {
  if (!svg) return;
  const g = document.createElementNS(SVG_NS, 'g');
  g.setAttribute('role', 'button');
  g.setAttribute('tabindex', '0');
  g.setAttribute('data-chord-measure', String(measureIndex));
  g.setAttribute('data-chord-scope', scope);
  g.setAttribute('data-chord-name', label);
  g.setAttribute('aria-label', `${measureIndex + 1}小節のコード ${label} を変更`);
  g.style.cursor = 'pointer';

  const approxTextW = Math.max(12, label.length * 7.8);
  const pillWidth = Math.max(26, Math.round(approxTextW + 12));
  const rect = document.createElementNS(SVG_NS, 'rect');
  rect.setAttribute('class', 'chord-badge-bg');
  rect.setAttribute('x', String(x - 6));
  rect.setAttribute('y', String(baselineY - 12));
  rect.setAttribute('width', String(pillWidth));
  rect.setAttribute('height', '17');
  rect.setAttribute('rx', '5');
  rect.setAttribute('fill', '#eef2ff');
  rect.setAttribute('stroke', '#a5b4fc');
  rect.setAttribute('stroke-width', '1');

  const text = document.createElementNS(SVG_NS, 'text');
  text.setAttribute('x', String(x));
  text.setAttribute('y', String(baselineY));
  text.setAttribute('fill', '#4338ca');
  text.setAttribute('font-family', 'system-ui, -apple-system, sans-serif');
  text.setAttribute('font-size', '12');
  text.setAttribute('font-weight', '700');
  text.textContent = label;

  g.appendChild(rect);
  g.appendChild(text);
  svg.appendChild(g);
}

/**
 * Renders one grand-staff system (or an 8-bar compact chunk) into `container`
 * and registers SVG note elements for 60fps playback highlighting.
 */
function renderSystemIntoContainer({
  container,
  line,
  totalMeasures,
  leftMargin,
  topMargin,
  staveGap,
  svgWidth,
  svgHeight,
  song,
  scoreMeasures,
  noteById,
  showChords,
  hasKeyAccidentals,
  renderedNotes,
  lineEl,
  showStartChrome = true,
  suppressEndBarline = false,
  globalOffsetBase = 0,
  interactiveChords = false,
}: RenderSystemParams): SVGSVGElement | null {
  const renderer = new Renderer(container, Renderer.Backends.SVG);
  renderer.resize(svgWidth, svgHeight);
  const svg = container.querySelector('svg');
  if (svg) {
    svg.setAttribute('viewBox', `0 0 ${svgWidth} ${svgHeight}`);
  }
  const context = renderer.getContext();
  const timeSigStr = `${song.timeSignature.numerator}/${song.timeSignature.denominator}`;

  const trebleY = topMargin;
  const bassY = topMargin + staveGap;
  let cursorX = leftMargin;
  let prevTrebleEntries: BuiltMeasureEntry[] | null = null;
  let prevBassEntries: BuiltMeasureEntry[] | null = null;

  for (let mIdx = line.startIdx; mIdx < line.endIdx; mIdx++) {
    const localIdx = mIdx - line.startIdx;
    const width = line.widths[localIdx];
    const isLineStart = localIdx === 0;
    const isLineEnd = mIdx === line.endIdx - 1;
    const isSongEnd = mIdx === totalMeasures - 1;

    const trebleStave = new Stave(cursorX, trebleY, width);
    const bassStave = new Stave(cursorX, bassY, width);

    trebleStave.setMeasure(mIdx + 1);

    if (isLineStart && showStartChrome) {
      trebleStave.addClef('treble');
      bassStave.addClef('bass');
      if (hasKeyAccidentals) {
        trebleStave.addKeySignature(song.keySignature);
        bassStave.addKeySignature(song.keySignature);
      }
    }
    if (mIdx === 0) {
      trebleStave.addTimeSignature(timeSigStr);
      bassStave.addTimeSignature(timeSigStr);
    }
    if (isSongEnd) {
      trebleStave.setEndBarType(BarlineType.END);
      bassStave.setEndBarType(BarlineType.END);
    } else if (isLineEnd && suppressEndBarline) {
      trebleStave.setEndBarType(BarlineType.NONE);
      bassStave.setEndBarType(BarlineType.NONE);
    }

    trebleStave.setContext(context).draw();
    bassStave.setContext(context).draw();

    if (isLineStart && showStartChrome) {
      new StaveConnector(trebleStave, bassStave)
        .setType('brace')
        .setContext(context)
        .draw();
      new StaveConnector(trebleStave, bassStave)
        .setType('singleLeft')
        .setContext(context)
        .draw();
    } else if (isLineStart && !showStartChrome) {
      // Connect top & bottom staves seamlessly at intermediate compact chunk boundaries
      new StaveConnector(trebleStave, bassStave)
        .setType('singleLeft')
        .setContext(context)
        .draw();
    }
    if (isLineEnd && !isSongEnd && !suppressEndBarline) {
      new StaveConnector(trebleStave, bassStave)
        .setType('singleRight')
        .setContext(context)
        .draw();
    } else if (isSongEnd) {
      new StaveConnector(trebleStave, bassStave)
        .setType('boldDoubleRight')
        .setContext(context)
        .draw();
    }

    const measureData = scoreMeasures[mIdx];
    const trebleEntries = createVexNotesForItems(
      measureData.trebleItems,
      'treble',
      noteById,
      song.keySignature
    );
    const bassEntries = createVexNotesForItems(
      measureData.bassItems,
      'bass',
      noteById,
      song.keySignature
    );

    const trebleNotes = trebleEntries.map((e) => e.staveNote);
    const bassNotes = bassEntries.map((e) => e.staveNote);

    const trebleVoice = new Voice({
      num_beats: song.timeSignature.numerator,
      beat_value: song.timeSignature.denominator,
    }).setStrict(false);
    trebleVoice.addTickables(trebleNotes);

    const bassVoice = new Voice({
      num_beats: song.timeSignature.numerator,
      beat_value: song.timeSignature.denominator,
    }).setStrict(false);
    bassVoice.addTickables(bassNotes);

    let trebleBeams: Beam[] = [];
    let bassBeams: Beam[] = [];
    try {
      trebleBeams = Beam.generateBeams(trebleNotes);
    } catch {
      trebleBeams = [];
    }
    try {
      bassBeams = Beam.generateBeams(bassNotes);
    } catch {
      bassBeams = [];
    }

    const startNoteX = Math.max(trebleStave.getNoteStartX(), bassStave.getNoteStartX());
    const endNoteX = Math.min(trebleStave.getNoteEndX(), bassStave.getNoteEndX());
    const formatWidth = Math.max(60, endNoteX - startNoteX - 12);

    new Formatter()
      .joinVoices([trebleVoice])
      .joinVoices([bassVoice])
      .format([trebleVoice, bassVoice], formatWidth);

    trebleVoice.draw(context, trebleStave);
    bassVoice.draw(context, bassStave);

    for (const beam of trebleBeams) {
      beam.setContext(context).draw();
    }
    for (const beam of bassBeams) {
      beam.setContext(context).draw();
    }

    const chordText = showChords
      ? song.arrangementMeta?.chordsByMeasure?.[mIdx]
      : undefined;
    if (chordText) {
      const chordParts = chordText
        .split(' / ')
        .map((part) => part.trim())
        .filter(Boolean);
      const firstChordX = Math.max(trebleStave.getNoteStartX() + 2, cursorX + 26);
      const chordY = trebleY + 13;
      const secondChordX =
        firstChordX + Math.max(48, (trebleStave.getNoteEndX() - firstChordX) * 0.5);

      if (interactiveChords) {
        if (chordParts.length === 1) {
          appendInteractiveChordBadge(
            svg,
            firstChordX,
            chordY,
            mIdx,
            'full',
            chordParts[0]
          );
        } else if (chordParts.length >= 2) {
          appendInteractiveChordBadge(
            svg,
            firstChordX,
            chordY,
            mIdx,
            'first',
            chordParts[0]
          );
          appendInteractiveChordBadge(
            svg,
            secondChordX,
            chordY,
            mIdx,
            'second',
            chordParts[1]
          );
        }
      } else {
        context.save();
        context.setFont('system-ui, -apple-system, sans-serif', 12, 'bold');
        context.setFillStyle('#4f46e5');
        if (chordParts.length === 1) {
          context.fillText(chordParts[0], firstChordX, chordY);
        } else if (chordParts.length >= 2) {
          context.fillText(chordParts[0], firstChordX, chordY);
          context.fillText(chordParts[1], secondChordX, chordY);
        }
        context.restore();
      }
    }

    // Intra-measure ties
    for (let i = 0; i < trebleEntries.length - 1; i++) {
      drawTiesBetweenEntries(trebleEntries[i], trebleEntries[i + 1], context);
    }
    for (let i = 0; i < bassEntries.length - 1; i++) {
      drawTiesBetweenEntries(bassEntries[i], bassEntries[i + 1], context);
    }

    // Cross-measure ties within the same rendered SVG system/chunk
    if (prevTrebleEntries && prevTrebleEntries.length > 0 && trebleEntries.length > 0) {
      drawTiesBetweenEntries(
        prevTrebleEntries[prevTrebleEntries.length - 1],
        trebleEntries[0],
        context
      );
    }
    if (prevBassEntries && prevBassEntries.length > 0 && bassEntries.length > 0) {
      drawTiesBetweenEntries(
        prevBassEntries[prevBassEntries.length - 1],
        bassEntries[0],
        context
      );
    }

    prevTrebleEntries = trebleEntries;
    prevBassEntries = bassEntries;

    const globalMeasureX = globalOffsetBase + cursorX;
    for (const entry of trebleEntries) {
      if (entry.item.kind !== 'note') continue;
      const el = entry.staveNote.getSVGElement();
      if (el) {
        renderedNotes.push({
          el,
          startStep: entry.item.startStep,
          endStep: entry.item.endStep,
          part: 'melody',
          measureX: globalMeasureX,
          lineEl,
        });
      }
    }
    for (const entry of bassEntries) {
      if (entry.item.kind !== 'note') continue;
      const el = entry.staveNote.getSVGElement();
      if (el) {
        renderedNotes.push({
          el,
          startStep: entry.item.startStep,
          endStep: entry.item.endStep,
          part: 'leftHand',
          measureX: globalMeasureX,
          lineEl,
        });
      }
    }

    cursorX += width;
  }

  return svg;
}

function buildChunkSignature(
  chunkMeasures: ScoreMeasure[],
  chunkChords: string[],
  widths: number[],
  song: Song,
  showChords: boolean,
  isFirstChunk: boolean,
  isLastChunk: boolean,
  interactiveChords: boolean,
  noteById: Map<string, NoteEvent>
): string {
  const accidentalsUsed: Array<[string, string | undefined]> = [];
  for (const m of chunkMeasures) {
    for (const item of m.trebleItems) {
      for (const id of item.sourceNoteIds) {
        const n = noteById.get(id);
        if (n?.accidental) accidentalsUsed.push([id, n.accidental]);
      }
    }
    for (const item of m.bassItems) {
      for (const id of item.sourceNoteIds) {
        const n = noteById.get(id);
        if (n?.accidental) accidentalsUsed.push([id, n.accidental]);
      }
    }
  }
  return JSON.stringify({
    k: song.keySignature,
    ts: song.timeSignature,
    sc: showChords,
    fc: isFirstChunk,
    lc: isLastChunk,
    ic: interactiveChords,
    w: widths,
    chords: showChords ? chunkChords : [],
    acc: accidentalsUsed,
    measures: chunkMeasures,
  });
}

export const GrandStaffView = React.forwardRef<
  GrandStaffViewHandle,
  GrandStaffViewProps
>(function GrandStaffView(
  {
    song,
    isStandMode,
    onEnterStandMode,
    measuresPerLine,
    showChords,
    onToggleShowChords,
    onChangeKeySignature,
    zoom,
    onZoomChange,
    onHorizontalScrollMeasure,
    onChordTap,
  },
  ref
) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const svgHostRef = useRef<HTMLDivElement | null>(null);
  const renderedNotesRef = useRef<RenderedNoteRef[]>([]);
  const lastScrolledMeasureXRef = useRef<number>(-1);
  const lastScrolledLineElRef = useRef<HTMLElement | null>(null);
  const [paperWidth, setPaperWidth] = useState<number>(662);

  const compactChunksRef = useRef<Map<number, CompactChunkCacheEntry>>(new Map());
  const compactMeasureOffsetsRef = useRef<number[]>([22]);
  const programmaticScrollUntilRef = useRef<number>(0);
  const lastScrollLeftRef = useRef<number>(0);
  const onHorizontalScrollMeasureRef = useRef(onHorizontalScrollMeasure);
  onHorizontalScrollMeasureRef.current = onHorizontalScrollMeasure;

  const effectiveScale = isStandMode ? 1 : Math.min(1, Math.max(0.5, zoom));
  const effectiveScaleRef = useRef<number>(effectiveScale);
  effectiveScaleRef.current = effectiveScale;
  const zoomRef = useRef<number>(zoom);
  zoomRef.current = zoom;
  const isStandModeRef = useRef<boolean>(isStandMode);
  isStandModeRef.current = isStandMode;
  const onZoomChangeRef = useRef(onZoomChange);
  onZoomChangeRef.current = onZoomChange;
  const pinchSessionRef = useRef<{ initialDist: number; initialZoom: number } | null>(
    null
  );

  const scoreMeasures = useMemo(() => buildGrandStaffScore(song), [song]);

  const noteById = useMemo(() => {
    const map = new Map<string, NoteEvent>();
    for (const n of song.tracks.melody) map.set(n.id, n);
    for (const n of song.tracks.leftHand) map.set(n.id, n);
    return map;
  }, [song.tracks.melody, song.tracks.leftHand]);

  const majorKeyOptions = useMemo(
    () => KEY_SIGNATURE_OPTIONS.filter((opt) => opt.mode === 'major'),
    []
  );
  const minorKeyOptions = useMemo(
    () => KEY_SIGNATURE_OPTIONS.filter((opt) => opt.mode === 'minor'),
    []
  );

  const unscaledXToMeasureFloat = useCallback((unscaledX: number): number => {
    const offsets = compactMeasureOffsetsRef.current;
    const totalMeasures = Math.max(0, offsets.length - 1);
    if (totalMeasures === 0) return 0;
    if (unscaledX <= offsets[0]) return 0;
    for (let m = 0; m < totalMeasures; m++) {
      const start = offsets[m];
      const end = offsets[m + 1];
      if (unscaledX < end) {
        const span = Math.max(1, end - start);
        return m + (unscaledX - start) / span;
      }
    }
    return totalMeasures;
  }, []);

  const measureFloatToUnscaledX = useCallback((measureFloat: number): number => {
    const offsets = compactMeasureOffsetsRef.current;
    const totalMeasures = Math.max(0, offsets.length - 1);
    if (totalMeasures === 0 || measureFloat <= 0) return 0;
    if (measureFloat >= totalMeasures) return offsets[totalMeasures];
    const m = Math.floor(measureFloat);
    const frac = measureFloat - m;
    return offsets[m] + frac * (offsets[m + 1] - offsets[m]);
  }, []);

  // Measure the paper container inner width cleanly when entering or resizing Music Stand Mode
  useLayoutEffect(() => {
    if (!isStandMode) return;
    const host = svgHostRef.current;
    if (!host) return;
    const updateWidth = () => {
      if (host.clientWidth > 0) {
        setPaperWidth(host.clientWidth);
      }
    };
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(host);
    return () => observer.disconnect();
  }, [isStandMode]);

  useImperativeHandle(
    ref,
    () => ({
      setPlayheadStep: (step: number | null) => {
        const refs = renderedNotesRef.current;
        let activeMeasureX: number | null = null;
        let activeLineEl: HTMLElement | undefined;

        for (let i = 0; i < refs.length; i++) {
          const entry = refs[i];
          const cls =
            entry.part === 'melody'
              ? 'note-playing-melody'
              : 'note-playing-lefthand';
          const isActive =
            step !== null && step >= entry.startStep && step < entry.endStep;

          if (isActive) {
            entry.el.classList.add(cls);
            if (activeMeasureX === null) {
              activeMeasureX = entry.measureX;
              activeLineEl = entry.lineEl;
            }
          } else {
            entry.el.classList.remove(cls);
          }
        }

        if (!isStandMode) {
          // Auto-follow active measure in compact horizontal view
          if (
            activeMeasureX !== null &&
            activeMeasureX !== lastScrolledMeasureXRef.current
          ) {
            lastScrolledMeasureXRef.current = activeMeasureX;
            const container = scrollContainerRef.current;
            if (container) {
              const scale = effectiveScaleRef.current;
              const scaledMeasureX = activeMeasureX * scale;
              const leftEdge = container.scrollLeft;
              const rightEdge = leftEdge + container.clientWidth;
              if (
                scaledMeasureX < leftEdge + 24 ||
                scaledMeasureX + 230 * scale > rightEdge
              ) {
                programmaticScrollUntilRef.current = performance.now() + 450;
                container.scrollTo({
                  left: Math.max(0, scaledMeasureX - 48 * scale),
                  behavior: 'smooth',
                });
              }
            }
          }
        } else if (activeLineEl && activeLineEl !== lastScrolledLineElRef.current) {
          lastScrolledLineElRef.current = activeLineEl;
          activeLineEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }

        if (step === null) {
          lastScrolledMeasureXRef.current = -1;
          lastScrolledLineElRef.current = null;
        }
      },
      scrollToStart: () => {
        lastScrolledMeasureXRef.current = -1;
        lastScrolledLineElRef.current = null;
        programmaticScrollUntilRef.current = performance.now() + 450;
        scrollContainerRef.current?.scrollTo({ left: 0, top: 0, behavior: 'smooth' });
      },
      scrollToMeasure: (measureFloat: number) => {
        if (isStandModeRef.current) return;
        const container = scrollContainerRef.current;
        if (!container) return;
        const unscaledX = measureFloatToUnscaledX(measureFloat);
        const maxScrollLeft = Math.max(
          0,
          container.scrollWidth - container.clientWidth
        );
        const targetLeft = Math.max(
          0,
          Math.min(maxScrollLeft, unscaledX * effectiveScaleRef.current)
        );
        programmaticScrollUntilRef.current = performance.now() + 140;
        lastScrollLeftRef.current = targetLeft;
        container.scrollLeft = targetLeft;
      },
    }),
    [isStandMode, measureFloatToUnscaledX]
  );

  // Instant vector scaling of rendered compact chunk SVGs without rebuilding VexFlow
  useLayoutEffect(() => {
    if (isStandMode) return;
    const scale = effectiveScale;
    for (const chunk of compactChunksRef.current.values()) {
      if (!chunk.svg) continue;
      chunk.svg.setAttribute('width', String(Math.round(chunk.width * scale)));
      chunk.svg.setAttribute('height', String(Math.round(chunk.height * scale)));
      chunk.svg.style.width = '';
      chunk.svg.style.height = '';
    }
  }, [effectiveScale, isStandMode]);

  // Emit user horizontal scroll positions in compact mode so PianoRollGrid + Minimap stay in sync
  useEffect(() => {
    if (isStandMode) return;
    const container = scrollContainerRef.current;
    if (!container) return;
    let rafId = 0;

    const handleScroll = () => {
      const curLeft = container.scrollLeft;
      if (Math.abs(curLeft - lastScrollLeftRef.current) < 1) return;
      lastScrollLeftRef.current = curLeft;
      if (performance.now() <= programmaticScrollUntilRef.current) return;
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        const measureFloat = unscaledXToMeasureFloat(
          curLeft / Math.max(0.1, effectiveScaleRef.current)
        );
        onHorizontalScrollMeasureRef.current?.(measureFloat);
      });
    };

    container.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      container.removeEventListener('scroll', handleScroll);
    };
  }, [isStandMode, unscaledXToMeasureFloat]);

  // Allow pinch / ctrl-wheel zooming directly over the compact sheet music
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const handleTouchStart = (e: TouchEvent) => {
      if (isStandModeRef.current || e.touches.length !== 2) return;
      const dist = Math.hypot(
        e.touches[1].clientX - e.touches[0].clientX,
        e.touches[1].clientY - e.touches[0].clientY
      );
      if (dist < 4) return;
      pinchSessionRef.current = {
        initialDist: dist,
        initialZoom: zoomRef.current,
      };
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (isStandModeRef.current) return;
      const session = pinchSessionRef.current;
      if (e.touches.length === 2 && session) {
        e.preventDefault();
        const dist = Math.hypot(
          e.touches[1].clientX - e.touches[0].clientX,
          e.touches[1].clientY - e.touches[0].clientY
        );
        onZoomChangeRef.current(session.initialZoom * (dist / session.initialDist));
      }
    };

    const handleTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        pinchSessionRef.current = null;
      }
    };

    const handleGesturePrevent = (e: Event) => {
      if (!isStandModeRef.current) {
        e.preventDefault();
      }
    };

    const handleWheel = (e: WheelEvent) => {
      if (isStandModeRef.current || (!e.ctrlKey && !e.metaKey)) return;
      e.preventDefault();
      onZoomChangeRef.current(zoomRef.current * Math.exp(-e.deltaY * 0.006));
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
  }, [isStandMode]);

  useEffect(() => {
    const host = svgHostRef.current;
    if (!host) return;

    const totalMeasures = scoreMeasures.length;
    if (totalMeasures === 0) {
      host.innerHTML = '';
      compactChunksRef.current.clear();
      renderedNotesRef.current = [];
      compactMeasureOffsetsRef.current = [22];
      return;
    }

    const topMargin = 12;
    const staveGap = 74;
    const keyOpt = getKeySignatureOption(song.keySignature);
    const keyAccidentalCount = Object.keys(keyOpt.accidentals).length;
    const hasKeyAccidentals = keyAccidentalCount > 0;

    if (!isStandMode) {
      const firstLeftMargin = 22;
      const firstW = 275 + keyAccidentalCount * 14;
      const otherW = 225;

      const offsets: number[] = [firstLeftMargin];
      let curOffset = firstLeftMargin;
      const allWidths: number[] = [];
      for (let m = 0; m < totalMeasures; m++) {
        const w = m === 0 ? firstW : otherW;
        allWidths.push(w);
        curOffset += w;
        offsets.push(curOffset);
      }
      compactMeasureOffsetsRef.current = offsets;

      const numChunks = Math.ceil(totalMeasures / COMPACT_CHUNK_SIZE);
      const chunkMap = compactChunksRef.current;

      // Clean up any non-chunk children (e.g., if switching back from Stand Mode)
      if (chunkMap.size === 0 && host.childElementCount > 0) {
        host.innerHTML = '';
      }

      for (const [existingIdx, entry] of chunkMap.entries()) {
        if (existingIdx >= numChunks) {
          entry.el.remove();
          chunkMap.delete(existingIdx);
        }
      }

      const compactHeight = 214;
      const scale = effectiveScaleRef.current;
      const nextRenderedNotes: RenderedNoteRef[] = [];

      for (let chunkIdx = 0; chunkIdx < numChunks; chunkIdx++) {
        const startIdx = chunkIdx * COMPACT_CHUNK_SIZE;
        const endIdx = Math.min(totalMeasures, startIdx + COMPACT_CHUNK_SIZE);
        const isFirstChunk = chunkIdx === 0;
        const isLastChunk = chunkIdx === numChunks - 1;
        const chunkLeftMargin = isFirstChunk ? firstLeftMargin : 0;
        const chunkRightMargin = isLastChunk ? 18 : 0;
        const widths = allWidths.slice(startIdx, endIdx);
        const chunkSvgWidth =
          chunkLeftMargin + widths.reduce((a, b) => a + b, 0) + chunkRightMargin;

        const chunkMeasures = scoreMeasures.slice(startIdx, endIdx);
        const chunkChords = (song.arrangementMeta?.chordsByMeasure ?? []).slice(
          startIdx,
          endIdx
        );
        const interactiveChords = Boolean(onChordTap);
        const signature = buildChunkSignature(
          chunkMeasures,
          chunkChords,
          widths,
          song,
          showChords,
          isFirstChunk,
          isLastChunk,
          interactiveChords,
          noteById
        );

        const existing = chunkMap.get(chunkIdx);
        if (existing && existing.signature === signature) {
          for (let i = 0; i < existing.notes.length; i++) {
            nextRenderedNotes.push(existing.notes[i]);
          }
          continue;
        }

        const chunkDiv = existing ? existing.el : document.createElement('div');
        chunkDiv.className = 'shrink-0';
        chunkDiv.innerHTML = '';
        if (!existing) {
          host.appendChild(chunkDiv);
        }

        const chunkNotes: RenderedNoteRef[] = [];
        const svg = renderSystemIntoContainer({
          container: chunkDiv,
          line: { startIdx, endIdx, widths },
          totalMeasures,
          leftMargin: chunkLeftMargin,
          topMargin,
          staveGap,
          svgWidth: chunkSvgWidth,
          svgHeight: compactHeight,
          song,
          scoreMeasures,
          noteById,
          showChords,
          hasKeyAccidentals,
          renderedNotes: chunkNotes,
          showStartChrome: isFirstChunk,
          suppressEndBarline: !isLastChunk,
          globalOffsetBase: isFirstChunk ? 0 : offsets[startIdx],
          interactiveChords,
        });

        if (svg) {
          svg.setAttribute('width', String(Math.round(chunkSvgWidth * scale)));
          svg.setAttribute('height', String(Math.round(compactHeight * scale)));
          svg.style.width = '';
          svg.style.height = '';
          svg.style.display = 'block';
          svg.style.overflow = 'visible';
        }

        chunkMap.set(chunkIdx, {
          signature,
          el: chunkDiv,
          svg,
          width: chunkSvgWidth,
          height: compactHeight,
          notes: chunkNotes,
        });

        for (let i = 0; i < chunkNotes.length; i++) {
          nextRenderedNotes.push(chunkNotes[i]);
        }
      }

      renderedNotesRef.current = nextRenderedNotes;
      return;
    }

    // Music Stand Mode: render each system as its own responsive SVG card for crisp reading & A4 print breaks
    compactChunksRef.current.clear();
    host.innerHTML = '';
    renderedNotesRef.current = [];

    const leftMargin = 14;
    const rightMargin = 10;
    const usableWidth = Math.max(360, paperWidth - leftMargin - rightMargin);
    const lines = computeStandScoreLines(
      totalMeasures,
      usableWidth,
      keyAccidentalCount,
      measuresPerLine
    );
    const systemSvgHeight = 206;

    lines.forEach((line, lineIdx) => {
      const systemDiv = document.createElement('div');
      systemDiv.className = 'music-stand-system';
      systemDiv.dataset.lineIndex = String(lineIdx);
      host.appendChild(systemDiv);

      const lineSvgWidth =
        leftMargin + line.widths.reduce((a, b) => a + b, 0) + rightMargin;

      const svg = renderSystemIntoContainer({
        container: systemDiv,
        line,
        totalMeasures,
        leftMargin,
        topMargin,
        staveGap,
        svgWidth: lineSvgWidth,
        svgHeight: systemSvgHeight,
        song,
        scoreMeasures,
        noteById,
        showChords,
        hasKeyAccidentals,
        renderedNotes: renderedNotesRef.current,
        lineEl: systemDiv,
      });

      if (svg) {
        svg.style.width = '100%';
        svg.style.height = 'auto';
        svg.style.display = 'block';
      }
    });
  }, [
    scoreMeasures,
    noteById,
    song,
    showChords,
    isStandMode,
    paperWidth,
    measuresPerLine,
    onChordTap,
  ]);

  const emitChordTapForElement = useCallback(
    (target: Element) => {
      if (isStandMode || !onChordTap) return;
      const measureIndex = Number(target.getAttribute('data-chord-measure'));
      const scope = (target.getAttribute('data-chord-scope') ?? 'full') as ChordSlotScope;
      const chordName = target.getAttribute('data-chord-name') ?? '';
      if (!Number.isFinite(measureIndex) || !chordName) return;
      const rect = target.getBoundingClientRect();
      onChordTap({
        measureIndex,
        scope,
        chordName,
        anchorRect: {
          left: rect.left,
          top: rect.top,
          bottom: rect.bottom,
          width: rect.width,
        },
      });
    },
    [isStandMode, onChordTap]
  );

  const handleCompactSvgClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const target = (e.target as Element | null)?.closest?.('[data-chord-measure]');
      if (!target) return;
      e.stopPropagation();
      emitChordTapForElement(target);
    },
    [emitChordTapForElement]
  );

  const handleCompactSvgKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const target = (e.target as Element | null)?.closest?.('[data-chord-measure]');
      if (!target) return;
      e.preventDefault();
      e.stopPropagation();
      emitChordTapForElement(target);
    },
    [emitChordTapForElement]
  );

  const hasChords = Boolean(
    song.arrangementMeta?.chordsByMeasure?.some((c) => c.trim().length > 0)
  );
  const keyOption = getKeySignatureOption(song.keySignature);
  const songTitleText = song.title.trim() || '無題の曲';

  if (isStandMode) {
    return (
      <section className="flex min-h-0 flex-1 flex-col bg-stone-200/75 print:block print:bg-white">
        <div
          ref={scrollContainerRef}
          className="piano-scroll flex-1 overflow-y-auto px-3 py-4 sm:px-6 sm:py-5 print:overflow-visible print:bg-white print:p-0"
        >
          <article className="mx-auto w-full max-w-[820px] rounded-2xl border border-stone-300/80 bg-white px-4 py-5 shadow-md sm:px-7 sm:py-6 lg:max-w-[920px] print:max-w-none print:rounded-none print:border-0 print:px-0 print:py-0 print:shadow-none">
            {/* Published-style Sheet Music Header */}
            <header className="mb-4 border-b border-stone-200 pb-2.5">
              <h1 className="text-center text-2xl font-bold tracking-wide text-stone-900 sm:text-[28px]">
                {songTitleText}
              </h1>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-stone-600">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-semibold">
                  <span className="tabular-nums text-stone-800">
                    ♩ = {song.tempo}
                  </span>
                  <span>{keyOption.label}</span>
                  <span>
                    {song.timeSignature.numerator}/{song.timeSignature.denominator}
                    拍子
                  </span>
                </div>
                <div className="text-stone-500">
                  {song.arrangementMeta ? (
                    <span>
                      左手伴奏 Lv.{song.arrangementMeta.difficulty}
                      {song.arrangementMeta.isManuallyEdited ? '（手動調整済）' : ''}
                    </span>
                  ) : (
                    <span>{song.measureCount}小節</span>
                  )}
                </div>
              </div>
            </header>

            {/* Per-System Score SVGs */}
            <div ref={svgHostRef} className="w-full space-y-2 print:space-y-3" />

            <footer className="mt-3 text-center text-[10px] text-stone-400 print:mt-4">
              PianoSketch — {song.measureCount}小節
            </footer>
          </article>
        </div>
      </section>
    );
  }

  return (
    <section className="flex shrink-0 flex-col bg-white shadow-2xs print:hidden">
      {/* Score Header Bar */}
      <div className="flex flex-nowrap items-center justify-between gap-2 border-b border-stone-200 bg-stone-50/80 px-2.5 py-1 sm:px-3">
        <div className="flex min-w-0 items-center gap-1.5 overflow-hidden">
          <span className="text-xs font-bold whitespace-nowrap text-stone-700">
            リアルタイム楽譜（大譜表）
          </span>
          <select
            aria-label="調を選択"
            value={song.keySignature}
            onChange={(e) => onChangeKeySignature(e.target.value as KeySignatureId)}
            className="h-6 shrink-0 cursor-pointer rounded-full border border-stone-300/80 bg-white px-2 text-[11px] font-bold text-stone-700 outline-hidden transition hover:border-stone-400 focus:border-blue-400"
          >
            <optgroup label="長調（12調）">
              {majorKeyOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="短調（12調）">
              {minorKeyOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </optgroup>
          </select>
          <span className="shrink-0 rounded-full bg-stone-200/80 px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap text-stone-700">
            {song.timeSignature.numerator}/{song.timeSignature.denominator}
          </span>

          {song.arrangementMeta && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold whitespace-nowrap text-emerald-800">
              <span>左手: Lv.{song.arrangementMeta.difficulty}</span>
              {song.arrangementMeta.isManuallyEdited && (
                <span className="rounded-full bg-amber-200 px-1.5 text-[9px] text-amber-900">
                  手動調整済
                </span>
              )}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {hasChords && (
            <button
              type="button"
              onClick={onToggleShowChords}
              aria-pressed={showChords}
              className={`inline-flex h-7 items-center rounded-lg border px-2 text-[11px] font-bold whitespace-nowrap transition active:scale-95 ${
                showChords
                  ? 'border-indigo-200 bg-indigo-50 text-indigo-800'
                  : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-100'
              }`}
            >
              コード {showChords ? 'ON' : 'OFF'}
            </button>
          )}

          <button
            type="button"
            onClick={onEnterStandMode}
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-stone-300 bg-white px-2 text-[11px] font-bold whitespace-nowrap text-stone-700 shadow-2xs transition hover:bg-stone-100 active:scale-95"
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>譜面台モード</span>
          </button>
        </div>
      </div>

      {/* Compact Chunked VexFlow SVG Host */}
      <div
        ref={scrollContainerRef}
        style={{ height: Math.round(COMPACT_SCORE_HEIGHT * effectiveScale) }}
        className="piano-scroll overflow-x-auto overflow-y-hidden bg-white px-1"
      >
        <div
          ref={svgHostRef}
          onClick={handleCompactSvgClick}
          onKeyDown={handleCompactSvgKeyDown}
          className="flex min-w-fit flex-nowrap items-start"
        />
      </div>
    </section>
  );
});
