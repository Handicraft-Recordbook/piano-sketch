import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Smartphone,
  Volume2,
  WifiOff,
  X,
} from 'lucide-react';

interface OfflineGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  dontShowAgain: boolean;
  onChangeDontShowAgain: (value: boolean) => void;
  onPlayNote: (midi: number) => void;
  isSampledPianoReady: boolean;
  isOnline: boolean;
}

interface MiniKeySpec {
  midi: number;
  solfege: string;
  noteName: string;
}

const WHITE_KEYS: MiniKeySpec[] = [
  { midi: 60, solfege: 'ド', noteName: 'C4' },
  { midi: 62, solfege: 'レ', noteName: 'D4' },
  { midi: 64, solfege: 'ミ', noteName: 'E4' },
  { midi: 65, solfege: 'ファ', noteName: 'F4' },
  { midi: 67, solfege: 'ソ', noteName: 'G4' },
  { midi: 69, solfege: 'ラ', noteName: 'A4' },
  { midi: 71, solfege: 'シ', noteName: 'B4' },
  { midi: 72, solfege: 'ド', noteName: 'C5' },
];

interface BlackKeySpec extends MiniKeySpec {
  /** Left position as percentage of the 8-white-key keyboard width */
  leftPercent: number;
}

const BLACK_KEYS: BlackKeySpec[] = [
  { midi: 61, solfege: 'ド#', noteName: 'C#4', leftPercent: 12.5 },
  { midi: 63, solfege: 'レ#', noteName: 'D#4', leftPercent: 25.0 },
  { midi: 66, solfege: 'ファ#', noteName: 'F#4', leftPercent: 50.0 },
  { midi: 68, solfege: 'ソ#', noteName: 'G#4', leftPercent: 62.5 },
  { midi: 70, solfege: 'ラ#', noteName: 'A#4', leftPercent: 75.0 },
];

/**
 * Illustration for Step 2: iPad Safari Share button -> "ホーム画面に追加"
 */
const SafariAddHomeIllustration: React.FC = () => (
  <svg
    viewBox="0 0 248 118"
    className="h-auto w-full rounded-xl border border-stone-200/80 bg-[#f7f5f0]"
    role="img"
    aria-label="Safariの共有ボタンからホーム画面に追加を選ぶ手順イラスト"
  >
    {/* Safari top toolbar frame */}
    <rect
      x="10"
      y="8"
      width="228"
      height="32"
      rx="9"
      fill="#ffffff"
      stroke="#d6d3d1"
      strokeWidth="1.2"
    />
    {/* Fake URL pill */}
    <rect x="20" y="15" width="160" height="18" rx="6" fill="#f5f5f4" />
    <circle cx="30" cy="24" r="3" fill="#10b981" />
    <text
      x="38"
      y="27"
      fontSize="8.5"
      fill="#57534e"
      fontFamily="system-ui, -apple-system, sans-serif"
    >
      piano-sketch (Safari)
    </text>

    {/* Highlighted iOS Share button */}
    <circle
      cx="210"
      cy="24"
      r="13"
      fill="#dbeafe"
      stroke="#2563eb"
      strokeWidth="1.5"
    />
    {/* Share icon: box + up arrow */}
    <rect
      x="204.5"
      y="21.5"
      width="11"
      height="9"
      rx="1.8"
      fill="none"
      stroke="#1d4ed8"
      strokeWidth="1.6"
    />
    <path
      d="M210 24.5 V16.5 M207 19.5 L210 16.5 L213 19.5"
      fill="none"
      stroke="#1d4ed8"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />

    {/* Arrow pointing from Share button to Share sheet */}
    <path
      d="M210 40 L210 50 L185 50"
      fill="none"
      stroke="#2563eb"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M189 47 L184 50 L189 53"
      fill="none"
      stroke="#2563eb"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />

    {/* Share sheet popup card */}
    <rect
      x="22"
      y="48"
      width="160"
      height="60"
      rx="10"
      fill="#ffffff"
      stroke="#cbd5e1"
      strokeWidth="1.2"
    />
    {/* Muted top menu row */}
    <rect x="32" y="55" width="90" height="8" rx="3" fill="#e7e5e4" />
    <line x1="30" y1="68" x2="174" y2="68" stroke="#f5f5f4" strokeWidth="1" />

    {/* Highlighted "ホーム画面に追加" menu row */}
    <rect
      x="28"
      y="72"
      width="148"
      height="28"
      rx="7"
      fill="#eff6ff"
      stroke="#3b82f6"
      strokeWidth="1.4"
    />
    <text
      x="38"
      y="90"
      fontSize="11"
      fontWeight="700"
      fill="#1e3a8a"
      fontFamily="system-ui, -apple-system, sans-serif"
    >
      ホーム画面に追加
    </text>
    {/* Plus-in-box icon */}
    <rect
      x="148"
      y="78"
      width="16"
      height="16"
      rx="4"
      fill="#ffffff"
      stroke="#2563eb"
      strokeWidth="1.4"
    />
    <path
      d="M156 82 V90 M152 86 H160"
      stroke="#2563eb"
      strokeWidth="1.7"
      strokeLinecap="round"
    />
  </svg>
);

/**
 * Illustration for Step 3: iPad Home Screen with PianoSketch icon + Offline OK badge
 */
const HomeScreenOfflineIllustration: React.FC = () => (
  <svg
    viewBox="0 0 248 118"
    className="h-auto w-full rounded-xl border border-stone-200/80 bg-[#f7f5f0]"
    role="img"
    aria-label="オフラインでもホーム画面のPianoSketchアイコンから起動できるイラスト"
  >
    {/* iPad mini frame */}
    <rect
      x="14"
      y="10"
      width="220"
      height="98"
      rx="14"
      fill="#ffffff"
      stroke="#cbd5e1"
      strokeWidth="1.5"
    />
    {/* Status bar */}
    <text
      x="26"
      y="24"
      fontSize="8"
      fontWeight="700"
      fill="#64748b"
      fontFamily="system-ui, -apple-system, sans-serif"
    >
      iPad
    </text>
    {/* Offline / Airplane badge */}
    <rect
      x="128"
      y="14"
      width="96"
      height="15"
      rx="7.5"
      fill="#ecfdf5"
      stroke="#6ee7b7"
      strokeWidth="1"
    />
    <text
      x="176"
      y="24.5"
      textAnchor="middle"
      fontSize="8"
      fontWeight="700"
      fill="#047857"
      fontFamily="system-ui, -apple-system, sans-serif"
    >
      ✈ オフライン起動OK
    </text>

    {/* Muted neighboring app icons */}
    <rect x="28" y="38" width="32" height="32" rx="8" fill="#f1f5f9" />
    <rect x="33" y="75" width="22" height="4" rx="2" fill="#e2e8f0" />

    <rect x="188" y="38" width="32" height="32" rx="8" fill="#f1f5f9" />
    <rect x="193" y="75" width="22" height="4" rx="2" fill="#e2e8f0" />

    {/* Highlighted PianoSketch app icon (matches public/icon.svg) */}
    <g transform="translate(96, 33)">
      <rect
        x="-4"
        y="-4"
        width="64"
        height="64"
        rx="16"
        fill="#eff6ff"
        stroke="#93c5fd"
        strokeWidth="1.2"
        strokeDasharray="3 2"
      />
      <rect
        x="4"
        y="4"
        width="48"
        height="48"
        rx="11"
        fill="#faf8f5"
        stroke="#d6d3d1"
        strokeWidth="1.2"
      />
      <rect
        x="10"
        y="13"
        width="36"
        height="30"
        rx="5"
        fill="#ffffff"
        stroke="#d6d3d1"
        strokeWidth="1.5"
      />
      <line x1="22" y1="14" x2="22" y2="42" stroke="#e7e5e4" strokeWidth="1.2" />
      <line x1="34" y1="14" x2="34" y2="42" stroke="#e7e5e4" strokeWidth="1.2" />
      <rect x="18" y="13" width="7" height="18" rx="1.5" fill="#334155" />
      <rect x="30" y="13" width="7" height="18" rx="1.5" fill="#334155" />
      <circle cx="40" cy="35.5" r="3.8" fill="#3b82f6" />
    </g>
    <text
      x="124"
      y="101"
      textAnchor="middle"
      fontSize="9"
      fontWeight="700"
      fill="#1e293b"
      fontFamily="system-ui, -apple-system, sans-serif"
    >
      PianoSketch
    </text>
  </svg>
);

export const OfflineGuideModal: React.FC<OfflineGuideModalProps> = ({
  isOpen,
  onClose,
  dontShowAgain,
  onChangeDontShowAgain,
  onPlayNote,
  isSampledPianoReady,
  isOnline,
}) => {
  const [activeMidi, setActiveMidi] = useState<number | null>(null);
  const [testedCount, setTestedCount] = useState<number>(0);
  const [lastPlayedText, setLastPlayedText] = useState<string | null>(null);
  const activeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    return () => {
      if (activeTimerRef.current !== null) {
        window.clearTimeout(activeTimerRef.current);
      }
    };
  }, []);

  if (!isOpen) return null;

  const triggerMiniKey = (key: MiniKeySpec) => {
    onPlayNote(key.midi);
    setActiveMidi(key.midi);
    setTestedCount((c) => c + 1);
    setLastPlayedText(`${key.solfege}（${key.noteName}）`);
    if (activeTimerRef.current !== null) {
      window.clearTimeout(activeTimerRef.current);
    }
    activeTimerRef.current = window.setTimeout(() => {
      setActiveMidi(null);
      activeTimerRef.current = null;
    }, 260);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/45 p-3 backdrop-blur-[2px] print:hidden"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="offline-guide-title"
        className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-stone-200 bg-[#faf8f5] text-stone-800 shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-stone-200 bg-white px-4 py-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600 ring-1 ring-sky-200">
              <Smartphone className="h-5 w-5" />
            </span>
            <div>
              <h2
                id="offline-guide-title"
                className="text-sm font-bold text-stone-900 sm:text-base"
              >
                オフラインで使用するための手順（iPad Safari）
              </h2>
              <p className="text-[11px] text-stone-500">
                この画面を開いたまま手順 1 → 2 を済ませると、いつでもオフラインで作曲できます
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="案内を閉じる"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-stone-400 transition hover:bg-stone-100 hover:text-stone-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Steps Content */}
        <div className="piano-scroll space-y-3 overflow-y-auto px-4 py-3">
          {/* Step 1: Interactive Keyboard + Audio/Cache confirmation */}
          <section className="rounded-xl border border-stone-200 bg-white p-3 shadow-2xs">
            <div className="mb-2 flex items-start gap-2">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[11px] font-bold text-white">
                1
              </span>
              <div className="text-xs leading-relaxed text-stone-700">
                <span className="font-bold text-stone-900">
                  iPad Safari で URL を開き、1度鍵盤を鳴らす
                </span>
                <span className="text-stone-500">
                  （ここでアプリ本体とグランドピアノ音源が端末にキャッシュされます）
                </span>
              </div>
            </div>

            {/* Interactive Mini Piano Keyboard */}
            <div className="rounded-xl border border-stone-200 bg-stone-100/80 p-2.5">
              <div className="relative mx-auto h-24 w-full max-w-md select-none">
                {/* White Keys */}
                <div className="grid h-full grid-cols-8 gap-0.5">
                  {WHITE_KEYS.map((key) => {
                    const isPressed = activeMidi === key.midi;
                    return (
                      <button
                        key={key.midi}
                        type="button"
                        onPointerDown={(e) => {
                          e.preventDefault();
                          triggerMiniKey(key);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            triggerMiniKey(key);
                          }
                        }}
                        aria-label={`試奏鍵盤 ${key.solfege} ${key.noteName}`}
                        className={`flex h-full flex-col items-center justify-end rounded-b-lg border pb-1.5 text-[11px] font-bold shadow-2xs transition ${
                          isPressed
                            ? 'translate-y-[1px] border-blue-400 bg-blue-100 text-blue-900'
                            : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-50'
                        }`}
                      >
                        <span>{key.solfege}</span>
                        <span className="text-[9px] font-medium text-stone-400">
                          {key.noteName}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Black Keys */}
                {BLACK_KEYS.map((key) => {
                  const isPressed = activeMidi === key.midi;
                  return (
                    <button
                      key={key.midi}
                      type="button"
                      onPointerDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        triggerMiniKey(key);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          triggerMiniKey(key);
                        }
                      }}
                      aria-label={`試奏鍵盤 ${key.solfege} ${key.noteName}`}
                      style={{
                        left: `calc(${key.leftPercent}% - 4.2%)`,
                        width: '8.4%',
                      }}
                      className={`absolute top-0 z-10 h-[58%] rounded-b-md border shadow-sm transition ${
                        isPressed
                          ? 'translate-y-[1px] border-blue-400 bg-blue-600'
                          : 'border-slate-900 bg-slate-800 hover:bg-slate-700'
                      }`}
                    />
                  );
                })}
              </div>

              {/* Sound & Cache Confirmation Status */}
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                {testedCount === 0 ? (
                  <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800">
                    <Volume2 className="h-3.5 w-3.5 text-amber-600" />
                    <span>上の鍵盤を1回タップして、音が鳴るか確認してください</span>
                  </div>
                ) : (
                  <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    <span>
                      音の確認OK！（♪ {lastPlayedText} を再生しました）
                    </span>
                  </div>
                )}

                {isSampledPianoReady ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    グランドピアノ音源キャッシュ済
                  </span>
                ) : !isOnline ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700">
                    <WifiOff className="h-3.5 w-3.5" />
                    オフライン（内蔵音源で再生）
                  </span>
                ) : testedCount > 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-800">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    グランドピアノ音源を端末に読み込み中…
                  </span>
                ) : null}
              </div>

              <p className="mt-1.5 text-[10px] text-stone-500">
                ※ 音が出ないときは、iPad の音量や消音モード（コントロールセンターのベル）をご確認ください。
              </p>
            </div>
          </section>

          {/* Steps 2 & 3 with custom illustrations */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {/* Step 2 */}
            <section className="flex flex-col rounded-xl border border-stone-200 bg-white p-3 shadow-2xs">
              <div className="mb-2 flex items-start gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[11px] font-bold text-white">
                  2
                </span>
                <p className="text-xs leading-relaxed text-stone-700">
                  Safari の共有ボタンから{' '}
                  <span className="font-bold text-stone-900">
                    「ホーム画面に追加」
                  </span>{' '}
                  をタップする。
                </p>
              </div>
              <div className="mt-auto">
                <SafariAddHomeIllustration />
              </div>
            </section>

            {/* Step 3 */}
            <section className="flex flex-col rounded-xl border border-stone-200 bg-white p-3 shadow-2xs">
              <div className="mb-2 flex items-start gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-[11px] font-bold text-white">
                  3
                </span>
                <p className="text-xs leading-relaxed text-stone-700">
                  以降は
                  <span className="font-bold text-stone-900">
                    機内モード・Wi-Fi オフ・Mac 電源オフ
                  </span>
                  でも、ホーム画面の PianoSketch アイコンから起動・作曲・端末内保存ができます。
                </p>
              </div>
              <div className="mt-auto">
                <HomeScreenOfflineIllustration />
              </div>
            </section>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 bg-white px-4 py-2.5">
          <label className="flex cursor-pointer items-center gap-2 text-xs text-stone-600 select-none">
            <input
              type="checkbox"
              checked={dontShowAgain}
              onChange={(e) => onChangeDontShowAgain(e.target.checked)}
              className="h-4 w-4 rounded border-stone-300 accent-blue-600"
            />
            <span>
              以降この案内を表示しない
              <span className="ml-1 hidden text-[10px] text-stone-400 sm:inline">
                （ホーム画面から起動時は自動で非表示）
              </span>
            </span>
          </label>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-stone-900 px-4 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-stone-800 active:scale-[0.98]"
          >
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
};
