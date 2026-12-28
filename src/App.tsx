import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AudioEngine } from './audio/AudioEngine';
import { ChordPickerPopover } from './components/ChordPickerPopover';
import { EditorControlBar } from './components/EditorControlBar';
import {
  GrandStaffView,
  type ChordTapPayload,
  type GrandStaffViewHandle,
} from './components/GrandStaffView';
import { LeftHandGeneratorBar } from './components/LeftHandGeneratorBar';
import { MusicStandToolbar } from './components/MusicStandToolbar';
import { OfflineGuideModal } from './components/OfflineGuideModal';
import { PianoRollGrid, type PianoRollGridHandle } from './components/PianoRollGrid';
import { PwaStatusToast } from './components/PwaStatusToast';
import { RhythmGameToolbar } from './components/RhythmGameToolbar';
import {
  RhythmGameView,
  type RhythmGameViewHandle,
} from './components/RhythmGameView';
import { SongLibraryDrawer } from './components/SongLibraryDrawer';
import { TopToolbar } from './components/TopToolbar';
import { usePwaStatus } from './hooks/usePwaStatus';
import { useWakeLock } from './hooks/useWakeLock';
import {
  generateLeftHandPart,
  getChordCandidatesForSlot,
  revoiceChordSlotInSong,
} from './music/leftHandArranger';
import { downloadSongAsMidi } from './music/midiExport';
import {
  MAX_MEASURE_COUNT,
  MIN_MEASURE_COUNT,
  generateNoteId,
  getTicksPerMeasure,
} from './music/pitchUtils';
import { createEmptySong } from './music/sampleSongs';
import type {
  FallSpeedPreset,
  KeyboardRangeMode,
  NoteLabelMode,
} from './music/rhythmGame';
import type { StandViewMode } from './music/scoreBuilder';
import {
  commitSongChange,
  createSongHistory,
  redoSongHistory,
  replaceSongWithoutHistory,
  undoSongHistory,
  type SongHistoryState,
} from './music/songHistory';
import {
  isOfflineGuideDismissed,
  isStandalonePwa,
  setOfflineGuideDismissed,
  shouldAutoShowOfflineGuide,
} from './pwa/offlineGuidePrefs';
import {
  deleteSavedSong,
  getLastOpenedSongId,
  listSavedSongs,
  saveSongCopyAs,
  saveSongToLibrary,
  setLastOpenedSongId,
  shouldAutoSaveSong,
} from './storage/songRepository';
import type {
  KeySignatureId,
  LeftHandDifficulty,
  NoteDurationOption,
  NoteEvent,
  PartId,
  Song,
} from './types/music';

const MIN_EDITOR_ZOOM = 0.5;
const MAX_EDITOR_ZOOM = 2.2;

function clampEditorZoom(zoom: number): number {
  return Math.max(MIN_EDITOR_ZOOM, Math.min(MAX_EDITOR_ZOOM, Math.round(zoom * 100) / 100));
}

export default function App() {
  const [history, setHistory] = useState<SongHistoryState>(() =>
    createSongHistory(createEmptySong())
  );
  const song = history.present;

  const [savedSongs, setSavedSongs] = useState<Song[]>([]);
  const [isLibraryOpen, setIsLibraryOpen] = useState<boolean>(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState<boolean>(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const userEditedBeforeLoadRef = useRef<boolean>(false);
  const latestSongRef = useRef<Song>(song);
  latestSongRef.current = song;
  const autoSaveTimerRef = useRef<number | null>(null);
  const saveOpTokenRef = useRef<number>(0);

  const isSavedInLibrary = useMemo(
    () => savedSongs.some((s) => s.id === song.id),
    [savedSongs, song.id]
  );

  const clearAutoSaveTimer = useCallback(() => {
    saveOpTokenRef.current += 1;
    if (autoSaveTimerRef.current !== null) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
  }, []);

  const [activePart, setActivePart] = useState<PartId>('melody');
  const [selectedDuration, setSelectedDuration] =
    useState<NoteDurationOption>(4);
  const [whiteKeysOnly, setWhiteKeysOnly] = useState<boolean>(false);
  const [showChords, setShowChords] = useState<boolean>(true);
  const [viewMode, setViewMode] = useState<'editor' | 'stand' | 'game'>('editor');
  const isStandMode = viewMode === 'stand';
  const isGameMode = viewMode === 'game';
  const [standViewMode, setStandViewMode] = useState<StandViewMode>('scroll');
  const [gameFallSpeed, setGameFallSpeed] = useState<FallSpeedPreset>(1);
  const [gameRangeMode, setGameRangeMode] = useState<KeyboardRangeMode>('auto');
  const [gameLabelMode, setGameLabelMode] = useState<NoteLabelMode>('cde');
  const [wakeLockEnabled, setWakeLockEnabled] = useState<boolean>(true);
  const [editorZoom, setEditorZoom] = useState<number>(1.0);
  const [chordPicker, setChordPicker] = useState<ChordTapPayload | null>(null);

  const pwaStatus = usePwaStatus();
  const [isStandalone, setIsStandalone] = useState<boolean>(() =>
    isStandalonePwa()
  );
  const [hideOfflineGuidePermanently, setHideOfflineGuidePermanently] =
    useState<boolean>(() => isOfflineGuideDismissed());
  const [isOfflineGuideOpen, setIsOfflineGuideOpen] = useState<boolean>(() =>
    shouldAutoShowOfflineGuide({
      isStandalone: isStandalonePwa(),
      isDismissed: isOfflineGuideDismissed(),
    })
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(display-mode: standalone)');
    const syncStandalone = () => {
      const next = isStandalonePwa();
      setIsStandalone(next);
      if (next) {
        setIsOfflineGuideOpen(false);
      }
    };
    syncStandalone();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', syncStandalone);
      return () => mq.removeEventListener('change', syncStandalone);
    }
    return undefined;
  }, []);

  const handleToggleHideOfflineGuide = useCallback((hide: boolean) => {
    setHideOfflineGuidePermanently(hide);
    setOfflineGuideDismissed(hide);
  }, []);

  const wakeLock = useWakeLock((isStandMode || isGameMode) && wakeLockEnabled);

  const handleEditorZoomChange = useCallback((nextZoom: number) => {
    setEditorZoom(clampEditorZoom(nextZoom));
  }, []);

  const [leftHandDifficulty, setLeftHandDifficulty] =
    useState<LeftHandDifficulty>(2);
  const [variationIndex, setVariationIndex] = useState<number>(0);
  const [arrangeStatus, setArrangeStatus] = useState<string | null>(null);

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isLooping, setIsLooping] = useState<boolean>(false);
  const [melodyEnabled, setMelodyEnabled] = useState<boolean>(true);
  const [leftHandEnabled, setLeftHandEnabled] = useState<boolean>(true);
  const [metronomeEnabled, setMetronomeEnabled] = useState<boolean>(false);
  const [isSampledPianoReady, setIsSampledPianoReady] =
    useState<boolean>(false);

  const gridRef = useRef<PianoRollGridHandle | null>(null);
  const scoreRef = useRef<GrandStaffViewHandle | null>(null);
  const gameRef = useRef<RhythmGameViewHandle | null>(null);
  const wasPlayingRef = useRef<boolean>(false);

  const audioEngineRef = useRef<AudioEngine | null>(null);
  if (!audioEngineRef.current) {
    audioEngineRef.current = new AudioEngine(song, {
      onPlayStateChange: (playing) => {
        setIsPlaying(playing);
      },
      onSampledReadyChange: (ready) => {
        setIsSampledPianoReady(ready);
      },
    });
  }

  // Load saved songs from IndexedDB on mount and auto-restore last opened song
  useEffect(() => {
    let active = true;
    void (async () => {
      const songs = await listSavedSongs();
      if (!active) return;
      setSavedSongs(songs);

      const lastId = getLastOpenedSongId();
      if (lastId && !userEditedBeforeLoadRef.current) {
        const match = songs.find((s) => s.id === lastId);
        if (match) {
          setHistory(createSongHistory(match));
          setHasUnsavedChanges(false);
          if (match.arrangementMeta) {
            setLeftHandDifficulty(match.arrangementMeta.difficulty);
          }
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Sync song state to AudioEngine
  useEffect(() => {
    audioEngineRef.current?.updateSong(song);
  }, [song]);

  // Dispose audio engine and clear auto-save timer on unmount
  useEffect(() => {
    const engine = audioEngineRef.current;
    return () => {
      clearAutoSaveTimer();
      engine?.dispose();
    };
  }, [clearAutoSaveTimer]);

  // Debounced auto-save for meaningful changes or existing saved songs
  useEffect(() => {
    if (!hasUnsavedChanges || !shouldAutoSaveSong(song, isSavedInLibrary)) {
      return;
    }

    clearAutoSaveTimer();
    const snapshot = song;
    const token = saveOpTokenRef.current;

    autoSaveTimerRef.current = window.setTimeout(() => {
      autoSaveTimerRef.current = null;
      void (async () => {
        const saved = await saveSongToLibrary(snapshot);
        if (saveOpTokenRef.current !== token) return;
        const list = await listSavedSongs();
        if (saveOpTokenRef.current !== token) return;
        setSavedSongs(list);
        if (latestSongRef.current === snapshot) {
          setLastOpenedSongId(saved.id);
          setHasUnsavedChanges(false);
        }
      })();
    }, 800);

    return () => {
      clearAutoSaveTimer();
    };
  }, [clearAutoSaveTimer, hasUnsavedChanges, isSavedInLibrary, song]);

  // Auto-clear status badges
  useEffect(() => {
    if (!arrangeStatus) return;
    const timer = window.setTimeout(() => setArrangeStatus(null), 5000);
    return () => window.clearTimeout(timer);
  }, [arrangeStatus]);

  useEffect(() => {
    if (!saveFeedback) return;
    const timer = window.setTimeout(() => setSaveFeedback(null), 2000);
    return () => window.clearTimeout(timer);
  }, [saveFeedback]);

  // Unlock iPad Safari AudioContext on first user interaction
  useEffect(() => {
    const handleUnlock = () => {
      void audioEngineRef.current?.unlock();
    };
    window.addEventListener('pointerdown', handleUnlock, {
      once: true,
      passive: true,
    });
    return () => {
      window.removeEventListener('pointerdown', handleUnlock);
    };
  }, []);

  // 60fps playhead animation loop while playing
  useEffect(() => {
    if (!isPlaying) {
      const justStopped = wasPlayingRef.current;
      wasPlayingRef.current = false;
      const step = audioEngineRef.current?.getCurrentStep() ?? 0;
      const pausedOrNull = step > 0 ? step : null;
      const followOpt =
        justStopped && step > 0 ? { autoFollow: true } : undefined;
      gridRef.current?.setPlayheadStep(pausedOrNull, followOpt);
      scoreRef.current?.setPlayheadStep(pausedOrNull, followOpt);
      gameRef.current?.setPlayheadStep(step, false);
      return;
    }

    wasPlayingRef.current = true;
    let rafId = 0;
    const tick = () => {
      const step = audioEngineRef.current?.getCurrentStep() ?? 0;
      gridRef.current?.setPlayheadStep(step, { autoFollow: true });
      scoreRef.current?.setPlayheadStep(step, { autoFollow: true });
      gameRef.current?.setPlayheadStep(step, true);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [isPlaying, viewMode]);

  const handleUndo = useCallback(() => {
    userEditedBeforeLoadRef.current = true;
    setArrangeStatus(null);
    setHasUnsavedChanges(true);
    setHistory((h) => undoSongHistory(h));
  }, []);

  const handleRedo = useCallback(() => {
    userEditedBeforeLoadRef.current = true;
    setArrangeStatus(null);
    setHasUnsavedChanges(true);
    setHistory((h) => redoSongHistory(h));
  }, []);

  // Keyboard shortcuts for Undo / Redo (Cmd/Ctrl+Z, Cmd/Ctrl+Shift+Z, Ctrl+Y)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
      } else if (e.ctrlKey && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if (e.key === 'Escape' && (isStandMode || isGameMode)) {
        e.preventDefault();
        setViewMode('editor');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleUndo, handleRedo, isStandMode, isGameMode]);

  const hasMelody = song.tracks.melody.length > 0;
  const hasLeftHand = song.tracks.leftHand.length > 0;
  const hasChords = useMemo(
    () =>
      Boolean(
        song.arrangementMeta?.chordsByMeasure?.some((c) => c.trim().length > 0)
      ),
    [song.arrangementMeta]
  );

  const handlePrintScore = useCallback(() => {
    audioEngineRef.current?.stop();
    scoreRef.current?.setPlayheadStep(null);
    window.requestAnimationFrame(() => {
      window.print();
    });
  }, []);

  const handleTitleChange = useCallback((title: string) => {
    userEditedBeforeLoadRef.current = true;
    setHasUnsavedChanges(true);
    setHistory((h) =>
      replaceSongWithoutHistory(h, {
        ...h.present,
        title,
        updatedAt: new Date().toISOString(),
      })
    );
  }, []);

  const handleKeySignatureChange = useCallback((keySignature: KeySignatureId) => {
    userEditedBeforeLoadRef.current = true;
    setHasUnsavedChanges(true);
    setHistory((h) =>
      commitSongChange(h, {
        ...h.present,
        keySignature,
        updatedAt: new Date().toISOString(),
      })
    );
  }, []);

  const handleTogglePlay = useCallback(() => {
    const engine = audioEngineRef.current;
    if (!engine) return;
    if (engine.getIsPlaying()) {
      engine.stopToPlayStart();
    } else if (viewMode === 'game') {
      void engine.play(undefined, { leadInSteps: 16 });
    } else {
      void engine.play();
    }
  }, [viewMode]);

  const handleRewind = useCallback(() => {
    const engine = audioEngineRef.current;
    if (!engine) return;
    engine.stop();
    gridRef.current?.setPlayheadStep(null);
    gridRef.current?.scrollToMeasure(0);
    scoreRef.current?.setPlayheadStep(null);
    scoreRef.current?.scrollToStart();
    gameRef.current?.setPlayheadStep(0, false);
  }, []);

  const handleToggleLoop = useCallback(() => {
    setIsLooping((prev) => {
      const next = !prev;
      audioEngineRef.current?.setLoop(next);
      return next;
    });
  }, []);

  const handleTempoChange = useCallback((tempo: number) => {
    userEditedBeforeLoadRef.current = true;
    setHasUnsavedChanges(true);
    const clamped = Math.max(40, Math.min(180, Math.round(tempo)));
    setHistory((h) =>
      replaceSongWithoutHistory(h, {
        ...h.present,
        tempo: clamped,
        updatedAt: new Date().toISOString(),
      })
    );
  }, []);

  const handleToggleMelody = useCallback(() => {
    setMelodyEnabled((prev) => {
      const next = !prev;
      audioEngineRef.current?.setMelodyEnabled(next);
      return next;
    });
  }, []);

  const handleToggleLeftHand = useCallback(() => {
    setLeftHandEnabled((prev) => {
      const next = !prev;
      audioEngineRef.current?.setLeftHandEnabled(next);
      return next;
    });
  }, []);

  const handleToggleMetronome = useCallback(() => {
    setMetronomeEnabled((prev) => {
      const next = !prev;
      audioEngineRef.current?.setMetronomeEnabled(next);
      return next;
    });
  }, []);

  const handleAddNote = useCallback(
    (part: PartId, pitch: number, startStep: number, durationSteps: number) => {
      userEditedBeforeLoadRef.current = true;
      setHasUnsavedChanges(true);
      const newNote: NoteEvent = {
        id: generateNoteId(),
        pitch,
        startStep,
        durationSteps,
        velocity: 92,
      };
      setArrangeStatus(null);
      setHistory((h) => {
        const prev = h.present;
        const nextArrangementMeta =
          part === 'leftHand' && prev.arrangementMeta
            ? { ...prev.arrangementMeta, isManuallyEdited: true }
            : prev.arrangementMeta;

        return commitSongChange(h, {
          ...prev,
          updatedAt: new Date().toISOString(),
          tracks: {
            ...prev.tracks,
            [part]: [...prev.tracks[part], newNote],
          },
          arrangementMeta: nextArrangementMeta,
        });
      });
    },
    []
  );

  const handleUpdateNote = useCallback(
    (
      part: PartId,
      noteId: string,
      patch: Partial<Pick<NoteEvent, 'pitch' | 'startStep' | 'durationSteps'>>
    ) => {
      userEditedBeforeLoadRef.current = true;
      setHasUnsavedChanges(true);
      setArrangeStatus(null);
      setHistory((h) => {
        const prev = h.present;
        const nextArrangementMeta =
          part === 'leftHand' && prev.arrangementMeta
            ? { ...prev.arrangementMeta, isManuallyEdited: true }
            : prev.arrangementMeta;

        return commitSongChange(h, {
          ...prev,
          updatedAt: new Date().toISOString(),
          tracks: {
            ...prev.tracks,
            [part]: prev.tracks[part].map((n) =>
              n.id === noteId ? { ...n, ...patch } : n
            ),
          },
          arrangementMeta: nextArrangementMeta,
        });
      });
    },
    []
  );

  const handleDeleteNote = useCallback((part: PartId, noteId: string) => {
    userEditedBeforeLoadRef.current = true;
    setHasUnsavedChanges(true);
    setArrangeStatus(null);
    setHistory((h) => {
      const prev = h.present;
      const nextArrangementMeta =
        part === 'leftHand' && prev.arrangementMeta
          ? { ...prev.arrangementMeta, isManuallyEdited: true }
          : prev.arrangementMeta;

      return commitSongChange(h, {
        ...prev,
        updatedAt: new Date().toISOString(),
        tracks: {
          ...prev.tracks,
          [part]: prev.tracks[part].filter((n) => n.id !== noteId),
        },
        arrangementMeta: nextArrangementMeta,
      });
    });
  }, []);

  const handlePreviewPitch = useCallback((pitch: number, part: PartId) => {
    void audioEngineRef.current?.previewNote(pitch, part);
  }, []);

  const handleSeekStep = useCallback((step: number) => {
    audioEngineRef.current?.seek(step);
    gridRef.current?.setPlayheadStep(step);
    scoreRef.current?.setPlayheadStep(step);
    gameRef.current?.setPlayheadStep(step, isPlaying);
  }, [isPlaying]);

  const handleChangeMeasureCount = useCallback((nextCount: number) => {
    userEditedBeforeLoadRef.current = true;
    setHasUnsavedChanges(true);
    const clampedCount = Math.max(
      MIN_MEASURE_COUNT,
      Math.min(MAX_MEASURE_COUNT, nextCount)
    );
    setArrangeStatus(null);
    setHistory((h) => {
      const prev = h.present;
      const ticksPerMeasure = getTicksPerMeasure(prev.timeSignature);
      const maxTicks = clampedCount * ticksPerMeasure;
      const trimNotes = (list: NoteEvent[]) =>
        list
          .filter((n) => n.startStep < maxTicks)
          .map((n) =>
            n.startStep + n.durationSteps > maxTicks
              ? { ...n, durationSteps: maxTicks - n.startStep }
              : n
          );
      const nextChords = prev.arrangementMeta?.chordsByMeasure
        ? Array.from(
            { length: clampedCount },
            (_, idx) => prev.arrangementMeta!.chordsByMeasure[idx] ?? ''
          )
        : undefined;
      const nextLocked = prev.arrangementMeta?.lockedMeasures
        ? prev.arrangementMeta.lockedMeasures.filter((m) => m < clampedCount)
        : undefined;

      return commitSongChange(h, {
        ...prev,
        measureCount: clampedCount,
        updatedAt: new Date().toISOString(),
        tracks: {
          melody: trimNotes(prev.tracks.melody),
          leftHand: trimNotes(prev.tracks.leftHand),
        },
        arrangementMeta: prev.arrangementMeta
          ? {
              ...prev.arrangementMeta,
              chordsByMeasure: nextChords ?? prev.arrangementMeta.chordsByMeasure,
              lockedMeasures:
                nextLocked && nextLocked.length > 0 ? nextLocked : undefined,
            }
          : undefined,
      });
    });
  }, []);

  const lockedMeasures = useMemo(
    () => song.arrangementMeta?.lockedMeasures ?? [],
    [song.arrangementMeta?.lockedMeasures]
  );
  const lockedMeasuresSet = useMemo(
    () => new Set(lockedMeasures),
    [lockedMeasures]
  );

  const handleToggleLockMeasure = useCallback((measureIndex: number) => {
    userEditedBeforeLoadRef.current = true;
    setHasUnsavedChanges(true);
    let nowLocked = false;
    setHistory((h) => {
      const prev = h.present;
      if (measureIndex < 0 || measureIndex >= prev.measureCount) return h;
      const prevLocked = prev.arrangementMeta?.lockedMeasures ?? [];
      const set = new Set(prevLocked);
      if (set.has(measureIndex)) {
        set.delete(measureIndex);
        nowLocked = false;
      } else {
        set.add(measureIndex);
        nowLocked = true;
      }
      const nextLocked = Array.from(set).sort((a, b) => a - b);
      const baseMeta = prev.arrangementMeta ?? {
        difficulty: leftHandDifficulty,
        style: 'standard' as const,
        chordsByMeasure: Array.from({ length: prev.measureCount }, () => ''),
        isManuallyEdited: prev.tracks.leftHand.length > 0,
      };
      return commitSongChange(h, {
        ...prev,
        updatedAt: new Date().toISOString(),
        arrangementMeta: {
          ...baseMeta,
          lockedMeasures: nextLocked.length > 0 ? nextLocked : undefined,
        },
      });
    });
    setArrangeStatus(
      nowLocked
        ? `${measureIndex + 1}小節の左手とコードを固定しました`
        : `${measureIndex + 1}小節の固定を解除しました`
    );
  }, [leftHandDifficulty]);

  const handleUnlockAllMeasures = useCallback(() => {
    userEditedBeforeLoadRef.current = true;
    setHasUnsavedChanges(true);
    setHistory((h) => {
      const prev = h.present;
      if (!prev.arrangementMeta?.lockedMeasures?.length) return h;
      return commitSongChange(h, {
        ...prev,
        updatedAt: new Date().toISOString(),
        arrangementMeta: {
          ...prev.arrangementMeta,
          lockedMeasures: undefined,
        },
      });
    });
    setArrangeStatus('すべての小節の固定を解除しました');
  }, []);

  const runArrange = useCallback(
    (difficulty: LeftHandDifficulty, nextVariation: number) => {
      userEditedBeforeLoadRef.current = true;
      setHasUnsavedChanges(true);
      const prevLocked = (song.arrangementMeta?.lockedMeasures ?? []).filter(
        (m) => m >= 0 && m < song.measureCount
      );
      setHistory((h) => {
        const prev = h.present;
        if (prev.tracks.melody.length === 0) return h;
        const hLocked = (prev.arrangementMeta?.lockedMeasures ?? []).filter(
          (m) => m >= 0 && m < prev.measureCount
        );
        const arranged = generateLeftHandPart(prev, {
          difficulty,
          variationIndex: nextVariation,
          lockedMeasures: hLocked,
        });
        return commitSongChange(h, {
          ...prev,
          updatedAt: new Date().toISOString(),
          tracks: {
            ...prev.tracks,
            leftHand: arranged.notes,
          },
          arrangementMeta: {
            difficulty,
            style: arranged.style,
            chordsByMeasure: arranged.chordsByMeasure,
            isManuallyEdited: false,
            lockedMeasures: hLocked.length > 0 ? hLocked : undefined,
          },
        });
      });

      setLeftHandEnabled(true);
      audioEngineRef.current?.setLeftHandEnabled(true);
      setArrangeStatus(
        prevLocked.length > 0
          ? `Lv.${difficulty}を作成（固定${prevLocked.length}小節を維持）`
          : `Lv.${difficulty}を作成（パターン${(nextVariation % 3) + 1}）`
      );
    },
    [song.arrangementMeta?.lockedMeasures, song.measureCount]
  );

  const handleGenerateLeftHand = useCallback(() => {
    runArrange(leftHandDifficulty, variationIndex);
  }, [leftHandDifficulty, variationIndex, runArrange]);

  const handleNextVariation = useCallback(() => {
    const nextVar = (variationIndex + 1) % 3;
    setVariationIndex(nextVar);
    runArrange(leftHandDifficulty, nextVar);
  }, [leftHandDifficulty, variationIndex, runArrange]);

  const chordCandidates = useMemo(
    () =>
      chordPicker
        ? getChordCandidatesForSlot(
            song,
            chordPicker.measureIndex,
            chordPicker.scope,
            chordPicker.chordName,
            variationIndex
          )
        : [],
    [chordPicker, song, variationIndex]
  );

  const handleSelectChordFromPicker = useCallback(
    (newChordName: string) => {
      if (!chordPicker) return;
      const targetDifficulty =
        song.arrangementMeta?.difficulty ?? leftHandDifficulty;
      const result = revoiceChordSlotInSong(song, {
        measureIndex: chordPicker.measureIndex,
        scope: chordPicker.scope,
        chordName: newChordName,
        difficulty: targetDifficulty,
        variationIndex,
      });
      if (!result) return;

      userEditedBeforeLoadRef.current = true;
      setHasUnsavedChanges(true);
      setHistory((h) =>
        commitSongChange(h, {
          ...h.present,
          updatedAt: new Date().toISOString(),
          tracks: {
            ...h.present.tracks,
            leftHand: result.notes,
          },
          arrangementMeta: {
            difficulty: h.present.arrangementMeta?.difficulty ?? leftHandDifficulty,
            style: h.present.arrangementMeta?.style ?? 'standard',
            chordsByMeasure: result.chordsByMeasure,
            isManuallyEdited: false,
            lockedMeasures: h.present.arrangementMeta?.lockedMeasures,
          },
        })
      );

      setLeftHandEnabled(true);
      audioEngineRef.current?.setLeftHandEnabled(true);
      setArrangeStatus(
        `${chordPicker.measureIndex + 1}小節のコードを ${newChordName} に変更`
      );
      setChordPicker((prev) =>
        prev ? { ...prev, scope: result.nextScope, chordName: newChordName } : null
      );

      for (const pitch of result.previewPitches) {
        void audioEngineRef.current?.previewNote(pitch, 'leftHand', 0.55);
      }
    },
    [chordPicker, leftHandDifficulty, song, variationIndex]
  );

  const handleClearLeftHand = useCallback(() => {
    userEditedBeforeLoadRef.current = true;
    setHasUnsavedChanges(true);
    setChordPicker(null);
    const hasLocked = lockedMeasures.length > 0;
    setHistory((h) => {
      const prev = h.present;
      if (prev.tracks.leftHand.length === 0 && !prev.arrangementMeta) {
        return h;
      }
      const lockedSet = new Set(prev.arrangementMeta?.lockedMeasures ?? []);
      if (lockedSet.size > 0) {
        const ticksPerMeasure = getTicksPerMeasure(prev.timeSignature);
        const keptNotes = prev.tracks.leftHand.filter((n) =>
          lockedSet.has(Math.floor(n.startStep / ticksPerMeasure))
        );
        const keptChords = Array.from({ length: prev.measureCount }, (_, m) =>
          lockedSet.has(m)
            ? prev.arrangementMeta?.chordsByMeasure?.[m] ?? ''
            : ''
        );
        return commitSongChange(h, {
          ...prev,
          updatedAt: new Date().toISOString(),
          tracks: {
            ...prev.tracks,
            leftHand: keptNotes,
          },
          arrangementMeta: prev.arrangementMeta
            ? {
                ...prev.arrangementMeta,
                chordsByMeasure: keptChords,
              }
            : undefined,
        });
      }
      return commitSongChange(h, {
        ...prev,
        updatedAt: new Date().toISOString(),
        tracks: {
          ...prev.tracks,
          leftHand: [],
        },
        arrangementMeta: undefined,
      });
    });
    setArrangeStatus(
      hasLocked
        ? '固定中の小節を残して左手を削除しました'
        : '左手伴奏を削除しました'
    );
  }, [lockedMeasures.length]);

  // Song Library Persistence Handlers
  const flushPendingAutoSaveIfNeeded = useCallback(
    async (currentSong: Song, alreadySaved: boolean) => {
      clearAutoSaveTimer();
      if (hasUnsavedChanges && shouldAutoSaveSong(currentSong, alreadySaved)) {
        await saveSongToLibrary(currentSong);
        const list = await listSavedSongs();
        setSavedSongs(list);
      }
    },
    [clearAutoSaveTimer, hasUnsavedChanges]
  );

  const handleSaveWithTitle = useCallback(
    async (explicitTitle?: string) => {
      clearAutoSaveTimer();
      const targetSnapshot =
        explicitTitle !== undefined
          ? { ...song, title: explicitTitle.trim() || '無題の曲' }
          : song;
      const saved = await saveSongToLibrary(targetSnapshot);
      const list = await listSavedSongs();
      setSavedSongs(list);
      if (
        explicitTitle !== undefined ||
        latestSongRef.current.updatedAt === targetSnapshot.updatedAt
      ) {
        if (latestSongRef.current.id === saved.id) {
          setHistory((h) => replaceSongWithoutHistory(h, saved));
          setHasUnsavedChanges(false);
        }
      }
      setLastOpenedSongId(saved.id);
      setSaveFeedback('保存しました');
    },
    [clearAutoSaveTimer, song]
  );

  const handleQuickSave = useCallback(() => {
    void handleSaveWithTitle();
  }, [handleSaveWithTitle]);

  const handleSaveCopyAs = useCallback(
    async (newTitle: string) => {
      clearAutoSaveTimer();
      const copied = await saveSongCopyAs(song, newTitle);
      const list = await listSavedSongs();
      setSavedSongs(list);
      setHistory(createSongHistory(copied));
      setLastOpenedSongId(copied.id);
      setHasUnsavedChanges(false);
      setSaveFeedback('別名で保存しました');
    },
    [clearAutoSaveTimer, song]
  );

  const handleOpenSavedSong = useCallback(
    async (target: Song) => {
      userEditedBeforeLoadRef.current = true;
      setChordPicker(null);
      await flushPendingAutoSaveIfNeeded(song, isSavedInLibrary);
      audioEngineRef.current?.stop();
      gridRef.current?.setPlayheadStep(null);
      gridRef.current?.scrollToMeasure(0);
      scoreRef.current?.setPlayheadStep(null);
      scoreRef.current?.scrollToStart();
      setArrangeStatus(null);
      setHistory(createSongHistory(target));
      setLastOpenedSongId(target.id);
      setHasUnsavedChanges(false);
      if (target.arrangementMeta) {
        setLeftHandDifficulty(target.arrangementMeta.difficulty);
      }
    },
    [flushPendingAutoSaveIfNeeded, isSavedInLibrary, song]
  );

  const handleDeleteSavedSong = useCallback(
    async (id: string) => {
      clearAutoSaveTimer();
      await deleteSavedSong(id);
      const list = await listSavedSongs();
      setSavedSongs(list);
      if (getLastOpenedSongId() === id) {
        setLastOpenedSongId(null);
      }
      if (song.id === id) {
        // Prevent auto-save from immediately re-creating the deleted song
        setHasUnsavedChanges(false);
      }
    },
    [clearAutoSaveTimer, song.id]
  );

  const handleNewSong = useCallback(async () => {
    userEditedBeforeLoadRef.current = true;
    setChordPicker(null);
    await flushPendingAutoSaveIfNeeded(song, isSavedInLibrary);
    audioEngineRef.current?.stop();
    gridRef.current?.setPlayheadStep(null);
    gridRef.current?.scrollToMeasure(0);
    scoreRef.current?.setPlayheadStep(null);
    scoreRef.current?.scrollToStart();
    setArrangeStatus(null);
    const fresh = createEmptySong();
    setHistory(createSongHistory(fresh));
    setLastOpenedSongId(null);
    setHasUnsavedChanges(false);
  }, [flushPendingAutoSaveIfNeeded, isSavedInLibrary, song]);

  const handleExportMidi = useCallback((target: Song) => {
    downloadSongAsMidi(target);
  }, []);

  const handleCycleGameFallSpeed = useCallback(() => {
    setGameFallSpeed((prev) =>
      prev === 0.75 ? 1 : prev === 1 ? 1.5 : prev === 1.5 ? 2 : 0.75
    );
  }, []);

  const handleToggleGameRangeMode = useCallback(() => {
    setGameRangeMode((prev) => (prev === 'auto' ? 'full' : 'auto'));
  }, []);

  const handleCycleGameLabelMode = useCallback(() => {
    setGameLabelMode((prev) =>
      prev === 'cde' ? 'solfege' : prev === 'solfege' ? 'off' : 'cde'
    );
  }, []);

  return (
    <div
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        paddingRight: 'env(safe-area-inset-right)',
        paddingBottom: 'env(safe-area-inset-bottom)',
        paddingLeft: 'env(safe-area-inset-left)',
      }}
      className="flex h-dvh flex-col overflow-hidden bg-[#faf8f5] text-stone-800 print:block print:h-auto print:overflow-visible print:bg-white print:!p-0"
    >
      {isGameMode ? (
        <>
          <RhythmGameToolbar
            onExit={() => setViewMode('editor')}
            isPlaying={isPlaying}
            onTogglePlay={handleTogglePlay}
            onRewind={handleRewind}
            isLooping={isLooping}
            onToggleLoop={handleToggleLoop}
            tempo={song.tempo}
            onTempoChange={handleTempoChange}
            melodyEnabled={melodyEnabled}
            onToggleMelody={handleToggleMelody}
            leftHandEnabled={leftHandEnabled}
            onToggleLeftHand={handleToggleLeftHand}
            metronomeEnabled={metronomeEnabled}
            onToggleMetronome={handleToggleMetronome}
            fallSpeed={gameFallSpeed}
            onCycleFallSpeed={handleCycleGameFallSpeed}
            rangeMode={gameRangeMode}
            onToggleRangeMode={handleToggleGameRangeMode}
            labelMode={gameLabelMode}
            onCycleLabelMode={handleCycleGameLabelMode}
            wakeLockSupported={wakeLock.isSupported}
            wakeLockEnabled={wakeLockEnabled}
            wakeLockActive={wakeLock.isActive}
            onToggleWakeLock={() => setWakeLockEnabled((v) => !v)}
          />
          <RhythmGameView
            ref={gameRef}
            song={song}
            isPlaying={isPlaying}
            melodyEnabled={melodyEnabled}
            leftHandEnabled={leftHandEnabled}
            fallSpeed={gameFallSpeed}
            rangeMode={gameRangeMode}
            labelMode={gameLabelMode}
            onPlayKey={handlePreviewPitch}
            onSeekStep={handleSeekStep}
            onPausePlayback={() => audioEngineRef.current?.pause()}
            onResumeFromStep={(step) => void audioEngineRef.current?.play(step)}
          />
        </>
      ) : (
        <>
          {isStandMode ? (
            <MusicStandToolbar
              onExit={() => setViewMode('editor')}
              isPlaying={isPlaying}
              onTogglePlay={handleTogglePlay}
              onRewind={handleRewind}
              isLooping={isLooping}
              onToggleLoop={handleToggleLoop}
              tempo={song.tempo}
              onTempoChange={handleTempoChange}
              melodyEnabled={melodyEnabled}
              onToggleMelody={handleToggleMelody}
              leftHandEnabled={leftHandEnabled}
              onToggleLeftHand={handleToggleLeftHand}
              metronomeEnabled={metronomeEnabled}
              onToggleMetronome={handleToggleMetronome}
              hasChords={hasChords}
              showChords={showChords}
              onToggleShowChords={() => setShowChords((v) => !v)}
              standViewMode={standViewMode}
              onChangeStandViewMode={setStandViewMode}
              wakeLockSupported={wakeLock.isSupported}
              wakeLockEnabled={wakeLockEnabled}
              wakeLockActive={wakeLock.isActive}
              onToggleWakeLock={() => setWakeLockEnabled((v) => !v)}
              onPrint={handlePrintScore}
            />
          ) : (
            <TopToolbar
              title={song.title}
              onTitleChange={handleTitleChange}
              savedCount={savedSongs.length}
              isSavedInLibrary={isSavedInLibrary}
              hasUnsavedChanges={hasUnsavedChanges}
              saveFeedback={saveFeedback}
              onOpenLibrary={() => setIsLibraryOpen(true)}
              onQuickSave={handleQuickSave}
              isPlaying={isPlaying}
              onTogglePlay={handleTogglePlay}
              onRewind={handleRewind}
              isLooping={isLooping}
              onToggleLoop={handleToggleLoop}
              tempo={song.tempo}
              onTempoChange={handleTempoChange}
              melodyEnabled={melodyEnabled}
              onToggleMelody={handleToggleMelody}
              leftHandEnabled={leftHandEnabled}
              onToggleLeftHand={handleToggleLeftHand}
              metronomeEnabled={metronomeEnabled}
              onToggleMetronome={handleToggleMetronome}
              canUndo={history.past.length > 0}
              canRedo={history.future.length > 0}
              onUndo={handleUndo}
              onRedo={handleRedo}
              isSampledPianoReady={isSampledPianoReady}
              showOfflineGuideButton={!isStandalone}
              onOpenOfflineGuide={() => setIsOfflineGuideOpen(true)}
            />
          )}

          <GrandStaffView
            ref={scoreRef}
            song={song}
            isStandMode={isStandMode}
            onEnterStandMode={() => {
              setChordPicker(null);
              setViewMode('stand');
            }}
            onEnterGameMode={() => {
              setChordPicker(null);
              setViewMode('game');
            }}
            standViewMode={standViewMode}
            showChords={showChords}
            onToggleShowChords={() =>
              setShowChords((v) => {
                if (v) setChordPicker(null);
                return !v;
              })
            }
            onChangeKeySignature={(k) => {
              setChordPicker(null);
              handleKeySignatureChange(k);
            }}
            zoom={editorZoom}
            onZoomChange={handleEditorZoomChange}
            onHorizontalScrollMeasure={(m) => gridRef.current?.scrollToMeasure(m)}
            onChordTap={setChordPicker}
          />

          {!isStandMode && (
            <>
              <LeftHandGeneratorBar
                difficulty={leftHandDifficulty}
                onChangeDifficulty={setLeftHandDifficulty}
                hasMelody={hasMelody}
                hasLeftHand={hasLeftHand}
                isManuallyEdited={Boolean(song.arrangementMeta?.isManuallyEdited)}
                variationIndex={variationIndex}
                statusMessage={arrangeStatus}
                onGenerate={handleGenerateLeftHand}
                onNextVariation={handleNextVariation}
                onJumpToLeftHandEdit={() => setActivePart('leftHand')}
                onClearLeftHand={handleClearLeftHand}
                lockedMeasureCount={lockedMeasures.length}
                onUnlockAllMeasures={handleUnlockAllMeasures}
              />

              <EditorControlBar
                activePart={activePart}
                onChangeActivePart={setActivePart}
                selectedDuration={selectedDuration}
                onChangeDuration={setSelectedDuration}
                whiteKeysOnly={whiteKeysOnly}
                onToggleWhiteKeysOnly={() => setWhiteKeysOnly((v) => !v)}
                measureCount={song.measureCount}
                onChangeMeasureCount={handleChangeMeasureCount}
              />

              <PianoRollGrid
                ref={gridRef}
                song={song}
                activePart={activePart}
                selectedDuration={selectedDuration}
                whiteKeysOnly={whiteKeysOnly}
                showSolfege={true}
                zoom={editorZoom}
                minZoom={MIN_EDITOR_ZOOM}
                maxZoom={MAX_EDITOR_ZOOM}
                onZoomChange={handleEditorZoomChange}
                onAddNote={handleAddNote}
                onUpdateNote={handleUpdateNote}
                onDeleteNote={handleDeleteNote}
                onPreviewPitch={handlePreviewPitch}
                onSeekStep={handleSeekStep}
                onHorizontalScrollMeasure={(m) => scoreRef.current?.scrollToMeasure(m)}
                lockedMeasures={lockedMeasuresSet}
                onToggleLockMeasure={handleToggleLockMeasure}
              />
            </>
          )}
        </>
      )}

      <SongLibraryDrawer
        isOpen={isLibraryOpen}
        onClose={() => setIsLibraryOpen(false)}
        currentSong={song}
        hasUnsavedChanges={hasUnsavedChanges}
        savedSongs={savedSongs}
        onSaveCurrent={(t) => void handleSaveWithTitle(t)}
        onSaveCopyAs={(t) => void handleSaveCopyAs(t)}
        onOpenSong={(target) => void handleOpenSavedSong(target)}
        onDeleteSong={(id) => void handleDeleteSavedSong(id)}
        onNewSong={() => void handleNewSong()}
        onExportMidi={handleExportMidi}
      />

      {chordPicker && !isStandMode && !isGameMode && (
        <ChordPickerPopover
          measureIndex={chordPicker.measureIndex}
          scope={chordPicker.scope}
          anchorRect={chordPicker.anchorRect}
          candidates={chordCandidates}
          onSelectChord={handleSelectChordFromPicker}
          onClose={() => setChordPicker(null)}
          isMeasureLocked={lockedMeasuresSet.has(chordPicker.measureIndex)}
          onToggleLockMeasure={() => handleToggleLockMeasure(chordPicker.measureIndex)}
        />
      )}

      <OfflineGuideModal
        isOpen={isOfflineGuideOpen}
        onClose={() => setIsOfflineGuideOpen(false)}
        dontShowAgain={hideOfflineGuidePermanently}
        onChangeDontShowAgain={handleToggleHideOfflineGuide}
        onPlayNote={(pitch) =>
          void audioEngineRef.current?.previewNote(pitch, 'melody', 0.5)
        }
        isSampledPianoReady={isSampledPianoReady}
        isOnline={pwaStatus.isOnline}
      />

      <PwaStatusToast />
    </div>
  );
}
