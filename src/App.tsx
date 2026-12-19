import { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, Volume2, VolumeX, ArrowUp, ArrowDown, Megaphone } from 'lucide-react';
import { ThrillerStreetEngine } from './game/engine';
import {
  type HudSnapshot,
  POSTER_ASSETS,
  type RunSummary,
  loadBestStats,
} from './game/types';

function MarqueeTitleLockup() {
  return (
    <svg
      viewBox="0 0 560 132"
      className="w-full max-w-[490px] h-auto drop-shadow-[0_10px_28px_rgba(0,0,0,0.75)]"
      role="img"
      aria-label="Thriller Street"
    >
      <defs>
        <linearGradient id="tsPlate" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#1b1426" />
          <stop offset="100%" stopColor="#0f0c18" />
        </linearGradient>
        <linearGradient id="tsGold" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fef3c7" />
          <stop offset="55%" stopColor="#fbbf24" />
          <stop offset="100%" stopColor="#f59e0b" />
        </linearGradient>
        <linearGradient id="tsCrimson" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#dc2626" />
          <stop offset="50%" stopColor="#e11d48" />
          <stop offset="100%" stopColor="#b91c1c" />
        </linearGradient>
      </defs>

      {/* Outer cinema marquee plaque */}
      <rect x="10" y="10" width="540" height="112" rx="14" fill="url(#tsPlate)" stroke="url(#tsCrimson)" strokeWidth="4" />
      <rect x="20" y="20" width="520" height="92" rx="8" fill="none" stroke="#f59e0b" strokeOpacity="0.45" strokeWidth="1.5" />

      {/* Top & bottom twinkling marquee bulbs */}
      {Array.from({ length: 15 }).map((_, i) => {
        const bx = 38 + i * 34.5;
        return (
          <g key={i}>
            <circle cx={bx} cy="15" r="3" fill="#fef08a" className={i % 2 === 0 ? 'marquee-bulb' : 'marquee-bulb-alt'} />
            <circle cx={bx} cy="117" r="3" fill="#fef08a" className={i % 2 === 1 ? 'marquee-bulb' : 'marquee-bulb-alt'} />
          </g>
        );
      })}

      {/* Stylized fedora silhouette notch tucked at top-left accent */}
      <g transform="translate(42, 46) rotate(-14)">
        <ellipse cx="0" cy="6" rx="18" ry="4" fill="#e11d48" opacity="0.9" />
        <path d="M-9,5 L-6,-9 L6,-8 L9,5 Z" fill="#09090b" stroke="#fde68a" strokeWidth="1.2" />
      </g>

      {/* Display title */}
      <text
        x="284"
        y="66"
        textAnchor="middle"
        fill="#fef3c7"
        stroke="#7f1d1d"
        strokeWidth="3"
        paintOrder="stroke fill"
        style={{ fontFamily: '"Bricolage Grotesque", sans-serif', fontWeight: 800, fontSize: '46px', letterSpacing: '0.03em' }}
      >
        THRILLER
      </text>
      <text
        x="284"
        y="102"
        textAnchor="middle"
        fill="url(#tsGold)"
        style={{ fontFamily: '"Bricolage Grotesque", sans-serif', fontWeight: 800, fontSize: '30px', letterSpacing: '0.26em' }}
      >
        STREET
      </text>
    </svg>
  );
}

function FedoraIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 20" className={className} aria-hidden="true">
      <ellipse cx="14" cy="14" rx="12" ry="3.2" fill="currentColor" />
      <path d="M7.5,13 L9,4.5 L18.5,5.5 L20,13 Z" fill="currentColor" />
      <rect x="8.2" y="10.2" width="11.2" height="2.2" fill="#e11d48" />
    </svg>
  );
}

function RunnerIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="15" cy="5.5" r="2.2" fill="currentColor" />
      <path d="M7 13l4-4 3 3 4-1" />
      <path d="M11 9l-2 6 4 2 2 4" />
      <path d="M9 15l-4 3" />
    </svg>
  );
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<ThrillerStreetEngine | null>(null);

  const initialBest = loadBestStats();
  const [hud, setHud] = useState<HudSnapshot>({
    mode: 'TITLE_MENU',
    distance: 0,
    bestDistance: initialBest.bestDistance,
    score: 0,
    bestScore: initialBest.bestScore,
    combo: 1,
    maxCombo: 1,
    screamEnergy: 100,
    screamCost: 35,
    pursuerGap: 62,
    pursuerGapMeters: 14,
    screamsCount: 0,
    postersPassed: 0,
    hatsDeflected: 0,
    speedBoostActive: false,
    muted: initialBest.muted,
  });
  const [summary, setSummary] = useState<RunSummary | null>(null);
  const [posterFailed, setPosterFailed] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const engine = new ThrillerStreetEngine(canvas, {
      onHud: (snapshot) => setHud(snapshot),
      onGameOver: (runSummary) => setSummary(runSummary),
    });
    engineRef.current = engine;
    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  const screamReady = hud.screamEnergy >= hud.screamCost;
  const dangerClose = hud.pursuerGap < 35;

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#090b14] text-[#f8f4ed]">
      {/* Isolated full-viewport game canvas */}
      <canvas ref={canvasRef} className="block w-full h-full" />

      {/* TITLE SCREEN OVERLAY */}
      {hud.mode === 'TITLE_MENU' && (
        <div
          className="fixed inset-0 flex flex-col justify-between p-6 sm:p-10 lg:p-14"
          style={{
            background:
              'linear-gradient(180deg, rgba(9,11,20,0.78) 0%, rgba(9,11,20,0.22) 48%, rgba(9,11,20,0.68) 100%)',
          }}
        >
          {/* Top-right mute affordance only */}
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => engineRef.current?.toggleMute()}
              className="flex items-center justify-center w-11 h-11 rounded-lg bg-[#141724]/85 border border-white/15 text-[#fef3c7] hover:bg-[#1f2438] transition-colors focus-visible:outline-2 focus-visible:outline-[#fbbf24] cursor-pointer"
              aria-label={hud.muted ? 'Unmute audio' : 'Mute audio'}
            >
              {hud.muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
            </button>
          </div>

          {/* Left-aligned upper lockup over calm negative space */}
          <div className="flex flex-col items-center sm:items-start gap-4 my-auto pb-16 sm:pb-24 max-w-xl">
            <MarqueeTitleLockup />
            <p className="text-base sm:text-lg text-[#f1eadc] font-medium tracking-wide drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)] text-center sm:text-left">
              Rand&rsquo;s Midnight Escape
              {hud.bestDistance > 0 && (
                <span className="text-[#fbbf24] font-mono-num text-sm ml-3">
                  · Best {hud.bestDistance} m
                </span>
              )}
            </p>

            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-4 pt-1">
              <button
                type="button"
                onClick={() => engineRef.current?.startGame()}
                className="inline-flex items-center gap-2.5 px-8 py-3.5 rounded-lg bg-[#e11d48] hover:bg-[#f43f5e] active:scale-[0.98] text-white font-display font-bold text-lg tracking-wide shadow-[0_6px_24px_rgba(225,29,72,0.45)] transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-[#fde047] whitespace-nowrap"
              >
                <Play className="w-5 h-5 fill-current" />
                Start Game
              </button>
            </div>
          </div>

          {/* Single flat control hint line */}
          <div className="flex justify-center sm:justify-start">
            <p className="text-xs sm:text-sm text-[#e2e8f0]/90 font-mono-num tracking-wide drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)]">
              Space / ↑ Jump · ↓ Slide · Shift Scream · Esc Pause
            </p>
          </div>
        </div>
      )}

      {/* ACTIVE PLAY HUD (pointer-events-none wrapper, >=85% canvas unobstructed) */}
      {hud.mode === 'PLAYING' && (
        <div className="pointer-events-none fixed inset-0 flex flex-col justify-between p-4 sm:p-5">
          {/* Top perimeter strip */}
          <div className="flex items-start justify-between gap-4">
            {/* Top-left: Distance, Score, Combo */}
            <div className="flex flex-col gap-0.5 drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)]">
              <div className="flex items-baseline gap-2.5">
                <span className="font-mono-num font-bold text-2xl sm:text-3xl leading-none text-[#fef3c7]">
                  {hud.distance} m
                </span>
                {hud.combo > 1 && (
                  <span className="font-display font-extrabold text-base text-[#fbbf24]">
                    ×{hud.combo}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 text-xs text-[#cbd5e1] font-mono-num">
                <span>{hud.score.toLocaleString()} pts</span>
                {hud.bestDistance > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Best {hud.bestDistance} m</span>
                  </>
                )}
              </div>
            </div>

            {/* Top-center: Slim Pursuer Gap Meter */}
            <div className="hidden sm:flex flex-col items-center gap-1 min-w-[200px] max-w-[260px] flex-1">
              <div className="flex items-center justify-between w-full text-xs font-mono-num drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]">
                <span className={`inline-flex items-center gap-1 ${dangerClose ? 'text-[#f87171] font-bold' : 'text-[#e2e8f0]'}`}>
                  <FedoraIcon className="w-4 h-3" />
                  {dangerClose ? 'CLOSE!' : 'Chasing'}
                </span>
                <span className="text-[#fef3c7]">{hud.pursuerGapMeters} m gap</span>
              </div>
              <div className="relative w-full h-2.5 rounded-full bg-[#090b14]/85 border border-white/15 overflow-hidden">
                <div
                  className="h-full transition-[width] duration-100 rounded-full"
                  style={{
                    width: `${hud.pursuerGap}%`,
                    backgroundColor: dangerClose ? '#ef4444' : hud.speedBoostActive ? '#34d399' : '#fbbf24',
                  }}
                />
              </div>
            </div>

            {/* Top-right: Scream Energy + Utility Buttons */}
            <div className="flex items-start gap-2.5">
              <div className="flex flex-col items-end gap-1 min-w-[96px] sm:min-w-[126px]">
                <span
                  className={`text-xs font-mono-num drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)] ${
                    screamReady ? 'text-[#fbbf24] font-bold' : 'text-[#94a3b8]'
                  }`}
                >
                  Scream {hud.screamEnergy}%
                </span>
                <div className="relative w-full h-2.5 rounded-full bg-[#090b14]/85 border border-white/15 overflow-hidden">
                  <div
                    className="h-full transition-[width] duration-100 rounded-full"
                    style={{
                      width: `${hud.screamEnergy}%`,
                      backgroundColor: screamReady ? '#f59e0b' : '#475569',
                    }}
                  />
                  {/* Ready threshold notch */}
                  <div
                    className="absolute top-0 bottom-0 w-px bg-white/70"
                    style={{ left: `${hud.screamCost}%` }}
                  />
                </div>
              </div>

              <div className="pointer-events-auto flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => engineRef.current?.toggleMute()}
                  className="flex items-center justify-center w-10 h-10 rounded-lg bg-[#141724]/85 border border-white/15 text-[#fef3c7] hover:bg-[#1f2438] transition-colors cursor-pointer"
                  aria-label={hud.muted ? 'Unmute audio' : 'Mute audio'}
                >
                  {hud.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => engineRef.current?.togglePause()}
                  className="flex items-center justify-center w-10 h-10 rounded-lg bg-[#141724]/85 border border-white/15 text-[#fef3c7] hover:bg-[#1f2438] transition-colors cursor-pointer"
                  aria-label="Pause game"
                >
                  <Pause className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Mobile compact gap strip */}
          <div className="sm:hidden flex flex-col gap-1 -mt-auto mb-auto pt-2 max-w-[200px]">
            <div className="flex items-center justify-between text-[11px] font-mono-num drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]">
              <span className={`inline-flex items-center gap-1 ${dangerClose ? 'text-[#f87171] font-bold' : 'text-[#e2e8f0]'}`}>
                <FedoraIcon className="w-3.5 h-2.5" />
                {dangerClose ? 'CLOSE!' : 'Gap'}
              </span>
              <span className="text-[#fef3c7]">{hud.pursuerGapMeters} m</span>
            </div>
            <div className="w-full h-2 rounded-full bg-[#090b14]/85 border border-white/15 overflow-hidden">
              <div
                className="h-full rounded-full"
                style={{
                  width: `${hud.pursuerGap}%`,
                  backgroundColor: dangerClose ? '#ef4444' : '#fbbf24',
                }}
              />
            </div>
          </div>

          {/* Bottom touch / quick action controls */}
          <div className="flex items-end justify-between gap-3">
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                engineRef.current?.triggerSlideDown();
              }}
              onPointerUp={() => engineRef.current?.triggerSlideUp()}
              onPointerLeave={() => engineRef.current?.triggerSlideUp()}
              className="pointer-events-auto inline-flex items-center justify-center gap-1.5 min-w-[88px] h-12 px-4 rounded-xl bg-[#141724]/82 border border-white/20 text-[#f8f4ed] font-semibold text-sm active:bg-[#242a40] active:scale-95 transition-transform cursor-pointer select-none"
            >
              <ArrowDown className="w-4 h-4" />
              Slide
            </button>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  engineRef.current?.triggerScream();
                }}
                className={`pointer-events-auto inline-flex items-center justify-center gap-1.5 min-w-[100px] h-12 px-4 rounded-xl border font-bold text-sm active:scale-95 transition-all cursor-pointer select-none ${
                  screamReady
                    ? 'bg-[#e11d48]/92 border-[#fde047]/65 text-white shadow-[0_4px_18px_rgba(225,29,72,0.45)]'
                    : 'bg-[#1e2235]/78 border-white/15 text-[#94a3b8]'
                }`}
              >
                <Megaphone className="w-4 h-4" />
                Scream
              </button>
              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  engineRef.current?.triggerJumpDown();
                }}
                onPointerUp={() => engineRef.current?.triggerJumpUp()}
                onPointerLeave={() => engineRef.current?.triggerJumpUp()}
                className="pointer-events-auto inline-flex items-center justify-center gap-1.5 min-w-[92px] h-12 px-4 rounded-xl bg-[#f59e0b]/92 border border-[#fef3c7]/50 text-[#111827] font-bold text-sm active:scale-95 transition-transform cursor-pointer select-none"
              >
                <ArrowUp className="w-4 h-4" />
                Jump
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PAUSED MODAL */}
      {hud.mode === 'PAUSED' && (
        <div className="fixed inset-0 flex items-center justify-center p-4 bg-[#070912]/72">
          <div className="w-full max-w-xs rounded-2xl bg-[#131624] border border-white/15 p-6 shadow-2xl flex flex-col gap-5 text-center">
            <h2 className="font-display font-extrabold text-3xl text-[#fef3c7]">Paused</h2>
            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => engineRef.current?.togglePause()}
                className="inline-flex items-center justify-center gap-2 py-3 px-4 rounded-lg bg-[#e11d48] hover:bg-[#f43f5e] text-white font-semibold cursor-pointer transition-colors"
              >
                <Play className="w-4 h-4 fill-current" />
                Resume
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.startGame()}
                className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#21263d] hover:bg-[#2b314f] text-[#f8f4ed] font-medium cursor-pointer transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
                Restart
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.returnToTitle()}
                className="py-2.5 px-4 rounded-lg text-[#cbd5e1] hover:text-white font-medium cursor-pointer transition-colors"
              >
                Title Screen
              </button>
            </div>
          </div>
        </div>
      )}

      {/* GAME OVER MODAL */}
      {hud.mode === 'GAME_OVER' && summary && (
        <div className="fixed inset-0 flex items-center justify-center p-4 bg-[#070912]/80">
          <div className="w-full max-w-lg rounded-2xl bg-[#131624] border border-[#e11d48]/50 p-6 sm:p-7 shadow-[0_24px_60px_rgba(0,0,0,0.75)] flex flex-col sm:flex-row items-center gap-6">
            {/* Framed scare poster thumbnail */}
            <div className="w-28 sm:w-36 shrink-0 aspect-[3/4] rounded-lg overflow-hidden border-2 border-[#f59e0b]/60 bg-[#1a1022] shadow-lg">
              {!posterFailed ? (
                <img
                  src={POSTER_ASSETS.fedora}
                  alt="Vintage fedora scare poster"
                  referrerPolicy="no-referrer"
                  onError={() => setPosterFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-[#e11d48]">
                  <FedoraIcon className="w-12 h-10" />
                </div>
              )}
            </div>

            {/* Stats & restart */}
            <div className="flex-1 w-full flex flex-col gap-4 text-center sm:text-left">
              <div>
                <h2 className="font-display font-extrabold text-3xl sm:text-4xl text-[#fef3c7] leading-tight">
                  Caught!
                </h2>
                <p className="text-sm text-[#cbd5e1] mt-1">
                  {summary.isNewBest
                    ? 'New personal best down Thriller Street.'
                    : 'Rand got cornered — try screaming earlier!'}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-x-5 gap-y-2.5 text-left border-t border-white/10 pt-3">
                <div>
                  <div className="text-xs text-[#94a3b8]">Distance</div>
                  <div className="font-mono-num font-bold text-lg text-[#fef3c7]">
                    {summary.distance} m
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#94a3b8]">Best</div>
                  <div className="font-mono-num font-bold text-lg text-[#fbbf24]">
                    {summary.bestDistance} m
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#94a3b8]">Score</div>
                  <div className="font-mono-num font-bold text-lg text-[#f8f4ed]">
                    {summary.score.toLocaleString()}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#94a3b8]">Screams</div>
                  <div className="font-mono-num font-bold text-lg text-[#f43f5e]">
                    {summary.screamsCount}
                  </div>
                </div>
              </div>

              <div className="text-xs text-[#94a3b8] font-mono-num">
                {summary.postersPassed} scare posters passed · {summary.hatsDeflected} hats deflected
              </div>

              <div className="flex items-center justify-center sm:justify-start gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => engineRef.current?.startGame()}
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-[#e11d48] hover:bg-[#f43f5e] text-white font-display font-bold text-base cursor-pointer transition-colors whitespace-nowrap"
                >
                  <RotateCcw className="w-4 h-4" />
                  Play Again
                </button>
                <button
                  type="button"
                  onClick={() => engineRef.current?.returnToTitle()}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-3 rounded-lg bg-[#21263d] hover:bg-[#2b314f] text-[#e2e8f0] font-medium text-sm cursor-pointer transition-colors whitespace-nowrap"
                >
                  <RunnerIcon className="w-4 h-4" />
                  Title
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
