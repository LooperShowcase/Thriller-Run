import { GameAudio } from './audio';
import {
  type GameMode,
  type HudSnapshot,
  POSTER_ASSETS,
  type RunSummary,
  loadBestStats,
  saveBestStats,
  saveMuted,
} from './types';

type PosterKey = keyof typeof POSTER_ASSETS;

interface BuildingPoster {
  key: PosterKey;
  rx: number; // relative x inside building (0..width)
  ry: number; // relative y from ground upward (negative)
  w: number;
  h: number;
  tilt: number;
  style: 'lightbox' | 'wheatpaste' | 'billboard';
  flickerSeed: number;
  passed: boolean;
  eyeFlash: number;
}

interface Building {
  x: number;
  w: number;
  h: number;
  tone: string;
  trimTone: string;
  accent: string;
  windowsCols: number;
  windowsRows: number;
  windowLitMask: number[];
  hasFireEscape: boolean;
  hasRoofBillboard: boolean;
  posters: BuildingPoster[];
}

interface LampPost {
  x: number;
  flickerSeed: number;
}

interface Obstacle {
  id: number;
  x: number;
  kind: 'trashcan' | 'barricade' | 'boombox' | 'wire';
  w: number;
  h: number;
  altitude: 'ground' | 'overhead';
  hit: boolean;
  sparkTimer: number;
}

interface HatProjectile {
  id: number;
  x: number;
  yOffset: number; // upward from ground
  vx: number;
  rot: number;
  level: 'low' | 'high';
  deflected: boolean;
  life: number;
}

interface Pickup {
  id: number;
  x: number;
  yOffset: number;
  kind: 'tape' | 'megaphone' | 'coffee';
  bobSeed: number;
  collected: boolean;
}

interface ScreamWave {
  x: number;
  y: number;
  vx: number;
  radius: number;
  maxRadius: number;
  alpha: number;
  hitPursuer: boolean;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  kind: 'spark' | 'dust' | 'drop' | 'ring' | 'glitter';
}

interface ComicPop {
  x: number;
  y: number;
  vx: number;
  vy: number;
  text: string;
  color: string;
  bg: string;
  scale: number;
  rot: number;
  life: number;
  maxLife: number;
}

interface RainDrop {
  x: number;
  y: number;
  len: number;
  speed: number;
  alpha: number;
}

interface EngineCallbacks {
  onHud: (snapshot: HudSnapshot) => void;
  onGameOver: (summary: RunSummary) => void;
}

const PASSIVE_SCREAMS = ['AAAAH!', 'EEEEK!', 'NOOO!', 'HELP!', 'WAIT—!', 'MAMA!'];
const PURSUER_QUIPS = ['HEE-HEE!', 'OW!', 'SHAMONE!'];
const SCREAM_COST = 35;

export class ThrillerStreetEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private callbacks: EngineCallbacks;
  private audio: GameAudio;

  private rafId: number | null = null;
  private lastTs = 0;
  private hudEmitAccum = 0;

  private width = 1280;
  private height = 720;
  private dpr = 1;
  private scale = 1;
  private groundY = 580;

  // Game mode & progression
  private mode: GameMode = 'TITLE_MENU';
  private distance = 0;
  private bestDistance = 0;
  private score = 0;
  private bestScore = 0;
  private combo = 1;
  private maxCombo = 1;
  private comboTimer = 0;
  private screamsCount = 0;
  private postersPassed = 0;
  private hatsDeflected = 0;

  // Speed & camera feel
  private baseSpeed = 420;
  private speed = 420;
  private speedBoostTimer = 0;
  private hitstopTimer = 0;
  private shakeMag = 0;
  private posterShake = 0;
  private worldTime = 0;
  private lightningFlash = 0;
  private nextLightning = 5.5;

  // Rand (player) state
  private randX = 480;
  private randY = 0; // height above ground (>= 0)
  private randVy = 0;
  private randGrounded = true;
  private randCoyote = 0;
  private randJumpBuffer = 0;
  private randSlideTimer = 0;
  private randStumbleTimer = 0;
  private randInvulnTimer = 0;
  private randRunCycle = 0;
  private randSquashX = 1;
  private randSquashY = 1;
  private screamEnergy = 100;
  private screamMouthTimer = 0;
  private passiveScreamTimer = 1.1;
  private footstepAccum = 0;

  // Pursuer (Michael-inspired gothic pop-star runner)
  private pursuerGap = 62; // 0 (caught) .. 100 (far behind)
  private pursuerDisplayX = 160;
  private pursuerRunCycle = 0;
  private pursuerAction: 'sprint' | 'lunge_windup' | 'lunge' | 'hat_windup' | 'stunned' = 'sprint';
  private pursuerActionTimer = 0;
  private pursuerCooldown = 3.2;
  private pursuerHatLevel: 'low' | 'high' = 'low';
  private pursuerStunSpin = 0;

  // Input flags
  private jumpHeld = false;
  private slideHeld = false;

  // World collections
  private buildings: Building[] = [];
  private lamps: LampPost[] = [];
  private obstacles: Obstacle[] = [];
  private hats: HatProjectile[] = [];
  private pickups: Pickup[] = [];
  private screamWaves: ScreamWave[] = [];
  private particles: Particle[] = [];
  private comicPops: ComicPop[] = [];
  private rain: RainDrop[] = [];
  private skyline: { x: number; w: number; h: number; spire: boolean }[] = [];

  private nextObstacleTimer = 1.4;
  private nextPickupTimer = 1.0;
  private entityIdSeq = 1;

  // Poster images
  private posterImages: Partial<Record<PosterKey, HTMLImageElement>> = {};
  private posterLoaded: Partial<Record<PosterKey, boolean>> = {};

  private resizeObserver: ResizeObserver | null = null;
  private reducedMotion = false;

  constructor(canvas: HTMLCanvasElement, callbacks: EngineCallbacks) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not initialize 2D canvas context');
    }
    this.ctx = context;
    this.callbacks = callbacks;

    const saved = loadBestStats();
    this.bestDistance = saved.bestDistance;
    this.bestScore = saved.bestScore;
    this.audio = new GameAudio(saved.muted);

    this.reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.loadPosters();
    this.handleResize();
    this.initWorld();
    this.attachEvents();
    this.emitHud(true);
    this.startLoop();
  }

  private loadPosters(): void {
    (Object.keys(POSTER_ASSETS) as PosterKey[]).forEach((key) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        this.posterLoaded[key] = true;
      };
      img.onerror = () => {
        this.posterLoaded[key] = false;
      };
      img.src = POSTER_ASSETS[key];
      this.posterImages[key] = img;
    });
  }

  private attachEvents(): void {
    window.addEventListener('keydown', this.onKeyDown, { passive: false });
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    if (this.canvas.parentElement) {
      this.resizeObserver.observe(this.canvas.parentElement);
    }
  }

  public destroy(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.resizeObserver?.disconnect();
  }

  private handleResize(): void {
    const parent = this.canvas.parentElement;
    const rect = parent ? parent.getBoundingClientRect() : { width: window.innerWidth, height: window.innerHeight };
    this.width = Math.max(320, Math.floor(rect.width));
    this.height = Math.max(320, Math.floor(rect.height));
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;

    this.scale = Math.max(0.68, Math.min(1.28, Math.min(this.width / 1120, this.height / 660)));
    this.groundY = Math.round(this.height * 0.81);
    this.randX = Math.round(Math.max(this.width * 0.43, Math.min(this.width * 0.50, 620 * this.scale + 120)));

    this.initRain();
  }

  private initRain(): void {
    const count = this.reducedMotion ? 24 : Math.min(115, Math.floor(this.width / 12));
    this.rain = Array.from({ length: count }, () => ({
      x: Math.random() * this.width,
      y: Math.random() * this.height,
      len: 14 + Math.random() * 18,
      speed: 780 + Math.random() * 420,
      alpha: 0.12 + Math.random() * 0.22,
    }));
  }

  private initWorld(): void {
    this.skyline = [];
    let sx = 0;
    while (sx < this.width + 600) {
      const sw = 70 + Math.random() * 110;
      const sh = 140 + Math.random() * 210;
      this.skyline.push({ x: sx, w: sw, h: sh, spire: Math.random() < 0.28 });
      sx += sw - 6;
    }

    this.buildings = [];
    let bx = -40;
    while (bx < this.width + 900) {
      const b = this.createBuilding(bx);
      this.buildings.push(b);
      bx += b.w;
    }

    this.lamps = [];
    let lx = 80;
    const lampSpacing = Math.max(250, 320 * this.scale);
    while (lx < this.width + 600) {
      this.lamps.push({ x: lx, flickerSeed: Math.random() * 10 });
      lx += lampSpacing;
    }
  }

  private createBuilding(x: number): Building {
    const w = Math.round((270 + Math.random() * 170) * this.scale);
    const maxBldH = Math.max(250, this.groundY - 56 * this.scale);
    const h = Math.round(Math.min(maxBldH, (330 + Math.random() * 165) * this.scale));

    const palettes = [
      { tone: '#1b1d30', trimTone: '#2c304a', accent: '#dc2626' },
      { tone: '#221b2d', trimTone: '#392d4a', accent: '#e11d48' },
      { tone: '#18212f', trimTone: '#28364d', accent: '#f59e0b' },
      { tone: '#241d25', trimTone: '#3d2f3e', accent: '#ef4444' },
    ];
    const pal = palettes[Math.floor(Math.random() * palettes.length)];

    const cols = Math.max(2, Math.floor(w / (64 * this.scale)));
    const rows = Math.max(3, Math.floor(h / (74 * this.scale)));
    const windowLitMask: number[] = [];
    for (let i = 0; i < cols * rows; i++) {
      windowLitMask.push(Math.random() < 0.34 ? 1 : 0);
    }

    // EVERY building has at least 1–2 prominent scare posters!
    const portraitKeys: PosterKey[] = ['fedora', 'thriller', 'moonwalk'];
    const posters: BuildingPoster[] = [];
    const pick = () => portraitKeys[Math.floor(Math.random() * portraitKeys.length)];

    const mainW = Math.min(w * 0.44, 152 * this.scale);
    const mainH = mainW * 1.33;
    const styleChoice: BuildingPoster['style'] =
      Math.random() < 0.58 ? 'lightbox' : 'wheatpaste';

    posters.push({
      key: pick(),
      rx: w * (0.10 + Math.random() * 0.08),
      ry: -Math.max(mainH + 34 * this.scale, h * 0.52),
      w: mainW,
      h: mainH,
      tilt: styleChoice === 'wheatpaste' ? (Math.random() - 0.5) * 0.09 : 0,
      style: styleChoice,
      flickerSeed: Math.random() * 20,
      passed: false,
      eyeFlash: 0,
    });

    // Second poster side-by-side or lower down so the street feels completely plastered!
    if (w > 260 * this.scale) {
      const secondW = Math.min(w * 0.34, 118 * this.scale);
      const secondH = secondW * 1.33;
      const k2 = portraitKeys[(portraitKeys.indexOf(posters[0].key) + 1 + Math.floor(Math.random() * 2)) % 3];
      posters.push({
        key: k2,
        rx: Math.min(w - secondW - 14 * this.scale, posters[0].rx + mainW + 18 * this.scale),
        ry: -Math.max(secondH + 26 * this.scale, h * 0.44 + (Math.random() - 0.5) * 40 * this.scale),
        w: secondW,
        h: secondH,
        tilt: (Math.random() - 0.5) * 0.11,
        style: Math.random() < 0.5 ? 'wheatpaste' : 'lightbox',
        flickerSeed: Math.random() * 20,
        passed: false,
        eyeFlash: 0,
      });
    }

    const hasRoofBillboard = Math.random() < 0.44;
    if (hasRoofBillboard) {
      const bw = Math.min(w * 0.86, 260 * this.scale);
      const bh = bw * 0.54;
      posters.push({
        key: 'billboard',
        rx: (w - bw) * 0.5,
        ry: -h - bh - 12 * this.scale,
        w: bw,
        h: bh,
        tilt: (Math.random() - 0.5) * 0.025,
        style: 'billboard',
        flickerSeed: Math.random() * 20,
        passed: false,
        eyeFlash: 0,
      });
    }

    return {
      x,
      w,
      h,
      tone: pal.tone,
      trimTone: pal.trimTone,
      accent: pal.accent,
      windowsCols: cols,
      windowsRows: rows,
      windowLitMask,
      hasFireEscape: Math.random() < 0.55,
      hasRoofBillboard,
      posters,
    };
  }

  public startGame(): void {
    this.audio.unlock();
    this.mode = 'PLAYING';
    this.distance = 0;
    this.score = 0;
    this.combo = 1;
    this.maxCombo = 1;
    this.comboTimer = 0;
    this.screamsCount = 0;
    this.postersPassed = 0;
    this.hatsDeflected = 0;

    this.baseSpeed = 430 * this.scale;
    this.speed = this.baseSpeed;
    this.speedBoostTimer = 0;
    this.hitstopTimer = 0;
    this.shakeMag = 0;
    this.posterShake = 0;

    this.randY = 0;
    this.randVy = 0;
    this.randGrounded = true;
    this.randCoyote = 0;
    this.randJumpBuffer = 0;
    this.randSlideTimer = 0;
    this.randStumbleTimer = 0;
    this.randInvulnTimer = 0;
    this.randSquashX = 1;
    this.randSquashY = 1;
    this.screamEnergy = 100;
    this.screamMouthTimer = 0.7;
    this.passiveScreamTimer = 0.7;

    this.pursuerGap = 62;
    this.pursuerAction = 'sprint';
    this.pursuerActionTimer = 0;
    this.pursuerCooldown = 2.6;
    this.pursuerStunSpin = 0;

    this.obstacles = [];
    this.hats = [];
    this.pickups = [];
    this.screamWaves = [];
    this.particles = [];
    this.comicPops = [];
    this.nextObstacleTimer = 1.15;
    this.nextPickupTimer = 0.8;

    this.jumpHeld = false;
    this.slideHeld = false;

    this.spawnComicPop(this.randX + 18 * this.scale, this.groundY - 135 * this.scale, 'AAAAAH!', '#fef3c7', '#dc2626', 1.15);
    this.audio.playScream('small');
    this.emitHud(true);
  }

  public togglePause(): void {
    if (this.mode === 'PLAYING') {
      this.mode = 'PAUSED';
      this.jumpHeld = false;
      this.slideHeld = false;
      this.emitHud(true);
    } else if (this.mode === 'PAUSED') {
      this.mode = 'PLAYING';
      this.lastTs = performance.now();
      this.emitHud(true);
    }
  }

  public returnToTitle(): void {
    this.mode = 'TITLE_MENU';
    this.obstacles = [];
    this.hats = [];
    this.pickups = [];
    this.screamWaves = [];
    this.comicPops = [];
    this.randY = 0;
    this.randVy = 0;
    this.randGrounded = true;
    this.randSlideTimer = 0;
    this.pursuerGap = 58;
    this.pursuerAction = 'sprint';
    this.jumpHeld = false;
    this.slideHeld = false;
    this.emitHud(true);
  }

  public toggleMute(): boolean {
    this.audio.unlock();
    const m = this.audio.toggleMute();
    saveMuted(m);
    this.emitHud(true);
    return m;
  }

  public triggerJumpDown(): void {
    this.audio.unlock();
    if (this.mode === 'TITLE_MENU' || this.mode === 'GAME_OVER') {
      this.startGame();
      return;
    }
    if (this.mode !== 'PLAYING') return;
    this.jumpHeld = true;
    this.randJumpBuffer = 0.13;
  }

  public triggerJumpUp(): void {
    this.jumpHeld = false;
  }

  public triggerSlideDown(): void {
    this.audio.unlock();
    if (this.mode !== 'PLAYING') return;
    this.slideHeld = true;
    if (!this.randGrounded) {
      // Fast-fall straight to slide
      this.randVy = Math.min(this.randVy, -820 * this.scale);
    } else if (this.randSlideTimer <= 0.05) {
      this.randSlideTimer = 0.52;
      this.randSquashX = 1.28;
      this.randSquashY = 0.72;
      this.audio.playSlide();
      this.spawnDustBurst(this.randX, this.groundY, 8, '#cbd5e1');
    }
  }

  public triggerSlideUp(): void {
    this.slideHeld = false;
  }

  public triggerScream(): void {
    this.audio.unlock();
    if (this.mode !== 'PLAYING') return;
    if (this.screamEnergy < SCREAM_COST) {
      this.spawnComicPop(this.randX, this.groundY - 115 * this.scale, 'NEED BREATH!', '#cbd5e1', '#1e293b', 0.78);
      return;
    }
    this.screamEnergy = Math.max(0, this.screamEnergy - SCREAM_COST);
    this.screamsCount += 1;
    this.screamMouthTimer = 0.65;
    this.shakeMag = Math.max(this.shakeMag, 9);
    this.posterShake = 1.0;

    // Slight forward adrenaline kick!
    this.pursuerGap = Math.min(100, this.pursuerGap + 5);

    const waveY = this.groundY - this.randY - (this.randSlideTimer > 0 ? 34 : 74) * this.scale;
    this.screamWaves.push({
      x: this.randX - 18 * this.scale,
      y: waveY,
      vx: -760 * this.scale,
      radius: 26 * this.scale,
      maxRadius: 118 * this.scale,
      alpha: 1,
      hitPursuer: false,
    });

    this.spawnComicPop(
      this.randX - 24 * this.scale,
      waveY - 62 * this.scale,
      'AAAAAAHHH!!',
      '#111827',
      '#fbbf24',
      1.35,
    );
    this.audio.playScream('blast');
    this.emitHud(true);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;
    if (['ArrowUp', 'ArrowDown', 'Space'].includes(code)) {
      e.preventDefault();
    }
    if (e.repeat) return;

    if (code === 'Escape' || code === 'KeyP') {
      if (this.mode === 'PLAYING' || this.mode === 'PAUSED') {
        this.togglePause();
      }
      return;
    }

    if (code === 'KeyM') {
      this.toggleMute();
      return;
    }

    if (this.mode === 'TITLE_MENU' || this.mode === 'GAME_OVER') {
      if (code === 'Enter' || code === 'Space') {
        this.startGame();
      }
      return;
    }

    if (this.mode !== 'PLAYING') return;

    if (code === 'Space' || code === 'ArrowUp' || code === 'KeyW') {
      this.triggerJumpDown();
    } else if (code === 'ArrowDown' || code === 'KeyS') {
      this.triggerSlideDown();
    } else if (
      code === 'ShiftLeft' ||
      code === 'ShiftRight' ||
      code === 'KeyX' ||
      code === 'KeyE' ||
      code === 'KeyK'
    ) {
      this.triggerScream();
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
      this.triggerJumpUp();
    } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
      this.triggerSlideUp();
    }
  };

  private onBlur = (): void => {
    this.jumpHeld = false;
    this.slideHeld = false;
    if (this.mode === 'PLAYING') {
      this.mode = 'PAUSED';
      this.emitHud(true);
    }
  };

  private startLoop(): void {
    this.lastTs = performance.now();
    const tick = (now: number) => {
      const rawDt = (now - this.lastTs) / 1000;
      this.lastTs = now;
      const dt = Math.min(Math.max(rawDt, 0), 0.05);

      this.update(dt);
      this.render();

      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private update(dt: number): void {
    if (this.mode === 'PAUSED') return;

    // Brief juicy hitstop on heavy impacts
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      this.shakeMag = Math.max(0, this.shakeMag - dt * 18);
      return;
    }

    this.worldTime += dt;
    this.shakeMag = Math.max(0, this.shakeMag - dt * 34);
    this.posterShake = Math.max(0, this.posterShake - dt * 2.8);
    this.lightningFlash = Math.max(0, this.lightningFlash - dt * 2.4);

    // Periodic dramatic lightning strike lighting up every scary poster!
    this.nextLightning -= dt;
    if (this.nextLightning <= 0) {
      this.lightningFlash = 0.78;
      this.nextLightning = 6.5 + Math.random() * 8.5;
      if (this.mode === 'PLAYING') {
        this.audio.playThunder();
      }
      this.buildings.forEach((b) =>
        b.posters.forEach((p) => {
          p.eyeFlash = 1.0;
        }),
      );
    }

    const isAttract = this.mode === 'TITLE_MENU';
    const isPlaying = this.mode === 'PLAYING';
    const isGameOver = this.mode === 'GAME_OVER';

    // Music groove
    const speedNorm = Math.min(1, this.distance / 1500);
    const danger = isPlaying ? Math.max(0, 1 - this.pursuerGap / 45) : 0;
    this.audio.tickMusic(dt, isPlaying, speedNorm, danger);

    if (isGameOver) {
      // Gentle rain and decay after caught
      this.updateRain(dt, 90);
      this.updateParticles(dt);
      this.updateComicPops(dt);
      return;
    }

    // Progressive speed ramp
    const targetBase = isAttract
      ? 320 * this.scale
      : Math.min(790 * this.scale, (430 + Math.pow(this.distance, 0.78) * 1.15) * this.scale);
    this.baseSpeed += (targetBase - this.baseSpeed) * Math.min(1, dt * 2.2);
    if (this.speedBoostTimer > 0) {
      this.speedBoostTimer = Math.max(0, this.speedBoostTimer - dt);
    }
    const boostMult = this.speedBoostTimer > 0 ? 1.24 : 1;
    const stumbleMult = this.randStumbleTimer > 0 ? 0.65 : 1;
    this.speed = this.baseSpeed * boostMult * stumbleMult;

    // Distance & Score
    if (isPlaying) {
      const metersDelta = (this.speed * dt) / (58 * this.scale);
      this.distance += metersDelta;
      this.score += metersDelta * 10 * this.combo;
      if (this.comboTimer > 0) {
        this.comboTimer -= dt;
        if (this.comboTimer <= 0) this.combo = 1;
      }
      this.screamEnergy = Math.min(100, this.screamEnergy + dt * (this.speedBoostTimer > 0 ? 22 : 13.5));
    }

    // Scroll world layers
    this.updateSkyline(dt);
    this.updateBuildings(dt, isPlaying);
    this.updateLamps(dt);
    this.updateRain(dt, this.speed * 0.45);

    // Update Rand
    this.updateRand(dt, isAttract);

    // Update Pursuer
    this.updatePursuer(dt, isPlaying, isAttract);

    // Spawn & update gameplay objects
    if (isPlaying) {
      this.updateSpawner(dt);
      this.updateObstacles(dt);
      this.updatePickups(dt);
      this.updateHats(dt);
    }
    this.updateScreamWaves(dt);
    this.updateParticles(dt);
    this.updateComicPops(dt);

    // Check Game Over
    if (isPlaying && this.pursuerGap <= 0) {
      this.handleCaught();
      return;
    }

    // Emit HUD at ~12 Hz to keep React lightweight
    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.085) {
      this.hudEmitAccum = 0;
      this.emitHud(false);
    }
  }

  private updateSkyline(dt: number): void {
    const move = this.speed * 0.14 * dt;
    for (const s of this.skyline) s.x -= move;
    while (this.skyline.length > 0 && this.skyline[0].x + this.skyline[0].w < -60) {
      this.skyline.shift();
    }
    while (this.skyline.length > 0) {
      const last = this.skyline[this.skyline.length - 1];
      if (last.x + last.w > this.width + 260) break;
      this.skyline.push({
        x: last.x + last.w - 6,
        w: 70 + Math.random() * 110,
        h: 140 + Math.random() * 210,
        spire: Math.random() < 0.28,
      });
    }
  }

  private updateBuildings(dt: number, isPlaying: boolean): void {
    const move = this.speed * 0.56 * dt;
    for (const b of this.buildings) {
      b.x -= move;
      for (const p of b.posters) {
        p.eyeFlash = Math.max(0, p.eyeFlash - dt * 1.4);
        const worldCenterX = b.x + p.rx + p.w * 0.5;
        if (!p.passed && worldCenterX < this.randX) {
          p.passed = true;
          if (isPlaying) {
            this.postersPassed += 1;
            p.eyeFlash = 0.72;
          }
        }
      }
    }
    while (this.buildings.length > 0 && this.buildings[0].x + this.buildings[0].w < -120) {
      this.buildings.shift();
    }
    while (this.buildings.length > 0) {
      const last = this.buildings[this.buildings.length - 1];
      if (last.x + last.w > this.width + 420) break;
      this.buildings.push(this.createBuilding(last.x + last.w));
    }
  }

  private updateLamps(dt: number): void {
    const move = this.speed * 0.92 * dt;
    const spacing = Math.max(250, 320 * this.scale);
    for (const l of this.lamps) l.x -= move;
    while (this.lamps.length > 0 && this.lamps[0].x < -120) {
      this.lamps.shift();
    }
    while (this.lamps.length > 0) {
      const last = this.lamps[this.lamps.length - 1];
      if (last.x > this.width + spacing) break;
      this.lamps.push({ x: last.x + spacing, flickerSeed: Math.random() * 10 });
    }
  }

  private updateRain(dt: number, wind: number): void {
    for (const r of this.rain) {
      r.x -= (wind + 110) * dt;
      r.y += r.speed * dt;
      if (r.y > this.height + 20) {
        r.y = -20 - Math.random() * 60;
        r.x = Math.random() * (this.width + 260);
      }
      if (r.x < -60) {
        r.x = this.width + Math.random() * 120;
      }
    }
  }

  private updateRand(dt: number, isAttract: boolean): void {
    this.randStumbleTimer = Math.max(0, this.randStumbleTimer - dt);
    this.randInvulnTimer = Math.max(0, this.randInvulnTimer - dt);
    this.screamMouthTimer = Math.max(0, this.screamMouthTimer - dt);

    // Squash & stretch recovery
    this.randSquashX += (1 - this.randSquashX) * Math.min(1, dt * 15);
    this.randSquashY += (1 - this.randSquashY) * Math.min(1, dt * 15);

    // Coyote time & jump buffering
    if (this.randGrounded) {
      this.randCoyote = 0.1;
    } else {
      this.randCoyote = Math.max(0, this.randCoyote - dt);
    }
    if (this.randJumpBuffer > 0) {
      this.randJumpBuffer = Math.max(0, this.randJumpBuffer - dt);
    }

    // Slide timer
    if (this.randSlideTimer > 0) {
      this.randSlideTimer = Math.max(0, this.randSlideTimer - dt);
      if (this.slideHeld && this.randGrounded && this.randSlideTimer < 0.08) {
        this.randSlideTimer = 0.08;
      }
    }

    // Execute buffered jump
    if (this.randJumpBuffer > 0 && this.randCoyote > 0) {
      this.randVy = 890 * this.scale;
      this.randGrounded = false;
      this.randCoyote = 0;
      this.randJumpBuffer = 0;
      this.randSlideTimer = 0;
      this.randSquashX = 0.78;
      this.randSquashY = 1.26;
      this.audio.playJump();
      this.spawnDustBurst(this.randX, this.groundY, 7, '#94a3b8');
    }

    // Gravity with variable jump height
    if (!this.randGrounded) {
      const gravity = (this.randVy > 0 && this.jumpHeld ? 1950 : 2750) * this.scale;
      this.randVy -= gravity * dt;
      this.randY += this.randVy * dt;
      if (this.randY <= 0) {
        this.randY = 0;
        this.randVy = 0;
        this.randGrounded = true;
        this.randSquashX = 1.24;
        this.randSquashY = 0.76;
        this.spawnDustBurst(this.randX, this.groundY, 6, '#94a3b8');
      }
    }

    // Run cycle & footsteps
    if (this.randGrounded) {
      this.randRunCycle += dt * (this.speed / (34 * this.scale));
      if (this.randSlideTimer <= 0) {
        this.footstepAccum += dt * (this.speed / (420 * this.scale));
        if (this.footstepAccum >= 0.24) {
          this.footstepAccum = 0;
          if (!isAttract) this.audio.playFootstep();
          this.spawnParticle({
            x: this.randX - 12 * this.scale,
            y: this.groundY - 2,
            vx: -this.speed * 0.28 + (Math.random() - 0.5) * 40,
            vy: -30 - Math.random() * 55,
            size: 2.5 * this.scale,
            color: '#93c5fd',
            alpha: 0.55,
            life: 0.22,
            maxLife: 0.22,
            kind: 'drop',
          });
        }
      } else {
        // Wet asphalt splash trail while sliding
        if (Math.random() < 0.55) {
          this.spawnParticle({
            x: this.randX - 16 * this.scale,
            y: this.groundY - 3,
            vx: -this.speed * 0.4,
            vy: -40 - Math.random() * 60,
            size: 2.6 * this.scale,
            color: '#e2e8f0',
            alpha: 0.65,
            life: 0.22,
            maxLife: 0.22,
            kind: 'drop',
          });
        }
      }
    }

    // Passive terrified screaming! (Always fulfills "Rand is screaming")
    this.passiveScreamTimer -= dt;
    const panicRate = isAttract ? 1.85 : this.pursuerGap < 35 ? 1.15 : 2.25;
    if (this.passiveScreamTimer <= 0) {
      this.passiveScreamTimer = panicRate + Math.random() * 0.9;
      this.screamMouthTimer = 0.42;
      const word = PASSIVE_SCREAMS[Math.floor(Math.random() * PASSIVE_SCREAMS.length)];
      this.spawnComicPop(
        this.randX - 12 * this.scale,
        this.groundY - this.randY - 124 * this.scale,
        word,
        '#fffbeb',
        this.pursuerGap < 35 ? '#dc2626' : '#e11d48',
        isAttract ? 0.85 : 0.92,
      );
      if (!isAttract && Math.random() < 0.55) {
        this.audio.playScream('small');
      }
    }

    // Sweat drops flying behind Rand's terrified head
    if (Math.random() < (this.pursuerGap < 35 ? 0.28 : 0.14)) {
      this.spawnParticle({
        x: this.randX - 6 * this.scale,
        y: this.groundY - this.randY - 98 * this.scale,
        vx: -110 - Math.random() * 80,
        vy: -70 - Math.random() * 50,
        size: 3.2 * this.scale,
        color: '#bae6fd',
        alpha: 0.85,
        life: 0.38,
        maxLife: 0.38,
        kind: 'drop',
      });
    }
  }

  private updatePursuer(dt: number, isPlaying: boolean, isAttract: boolean): void {
    this.pursuerRunCycle += dt * (this.speed / (36 * this.scale));

    if (isAttract) {
      this.pursuerGap = 54 + Math.sin(this.worldTime * 0.9) * 14;
      const targetX = this.computePursuerX();
      this.pursuerDisplayX += (targetX - this.pursuerDisplayX) * Math.min(1, dt * 6);
      return;
    }

    // Gentle creeping tension so you always feel chased!
    if (isPlaying && this.pursuerAction === 'sprint') {
      const creep = 2.4 + Math.min(3.1, this.distance / 520);
      this.pursuerGap = Math.max(0, this.pursuerGap - creep * dt);
      if (this.speedBoostTimer > 0) {
        this.pursuerGap = Math.min(100, this.pursuerGap + 14 * dt);
      }
    }

    // State machine for distinct telegraphed attacks
    this.pursuerActionTimer -= dt;
    if (this.pursuerAction === 'stunned') {
      this.pursuerStunSpin += dt * 16;
      if (this.pursuerActionTimer <= 0) {
        this.pursuerAction = 'sprint';
        this.pursuerStunSpin = 0;
        this.pursuerCooldown = 2.6 + Math.random() * 1.4;
      }
    } else if (this.pursuerAction === 'lunge_windup') {
      if (Math.random() < 0.45) {
        this.spawnParticle({
          x: this.pursuerDisplayX + (Math.random() - 0.5) * 40 * this.scale,
          y: this.groundY - 4,
          vx: -60,
          vy: -40 - Math.random() * 60,
          size: 3.5 * this.scale,
          color: '#fde047',
          alpha: 0.95,
          life: 0.3,
          maxLife: 0.3,
          kind: 'glitter',
        });
      }
      if (this.pursuerActionTimer <= 0) {
        this.pursuerAction = 'lunge';
        this.pursuerActionTimer = 0.65;
        this.spawnComicPop(this.pursuerDisplayX, this.groundY - 140 * this.scale, 'GLIDE!', '#111827', '#f59e0b', 0.9);
      }
    } else if (this.pursuerAction === 'lunge') {
      this.pursuerGap = Math.max(0, this.pursuerGap - 22 * dt);
      if (Math.random() < 0.6) {
        this.spawnParticle({
          x: this.pursuerDisplayX - 10 * this.scale,
          y: this.groundY - 8 - Math.random() * 70 * this.scale,
          vx: -140,
          vy: (Math.random() - 0.5) * 30,
          size: 3.5 * this.scale,
          color: '#fef08a',
          alpha: 0.85,
          life: 0.34,
          maxLife: 0.34,
          kind: 'glitter',
        });
      }
      if (this.pursuerActionTimer <= 0) {
        this.pursuerAction = 'sprint';
        this.pursuerCooldown = 3.0 + Math.random() * 1.8;
      }
    } else if (this.pursuerAction === 'hat_windup') {
      if (this.pursuerActionTimer <= 0) {
        this.spawnHatProjectile(this.pursuerHatLevel);
        this.pursuerAction = 'sprint';
        this.pursuerCooldown = 2.8 + Math.random() * 1.7;
      }
    } else {
      // Choose next telegraphed behavior
      this.pursuerCooldown -= dt;
      if (isPlaying && this.pursuerCooldown <= 0) {
        if (this.pursuerGap > 34 && Math.random() < 0.52) {
          this.pursuerAction = 'lunge_windup';
          this.pursuerActionTimer = 0.55;
          this.audio.playPursuerStinger();
          this.spawnComicPop(this.pursuerDisplayX + 10 * this.scale, this.groundY - 148 * this.scale, 'HEE-HEE!', '#fff', '#dc2626', 0.92);
        } else {
          this.pursuerAction = 'hat_windup';
          this.pursuerActionTimer = 0.52;
          this.pursuerHatLevel = Math.random() < 0.5 ? 'low' : 'high';
          this.audio.playPursuerStinger();
        }
      }
    }

    const targetX = this.computePursuerX();
    this.pursuerDisplayX += (targetX - this.pursuerDisplayX) * Math.min(1, dt * 8.5);
  }

  private computePursuerX(): number {
    const minX = Math.max(46 * this.scale, this.width * 0.04);
    const catchX = this.randX - 40 * this.scale;
    const t = this.pursuerGap / 100;
    return catchX - t * (catchX - minX);
  }

  private spawnHatProjectile(level: 'low' | 'high'): void {
    this.audio.playHatWhoosh();
    this.hats.push({
      id: this.entityIdSeq++,
      x: this.pursuerDisplayX + 26 * this.scale,
      yOffset: (level === 'low' ? 30 : 88) * this.scale,
      vx: this.baseSpeed * 0.65 + 210 * this.scale,
      rot: 0,
      level,
      deflected: false,
      life: 4.5,
    });
  }

  private updateSpawner(dt: number): void {
    this.nextObstacleTimer -= dt;
    if (this.nextObstacleTimer <= 0) {
      const difficulty = Math.min(1, this.distance / 1200);
      const minInterval = Math.max(0.95, 1.85 - difficulty * 0.68);
      this.nextObstacleTimer = minInterval + Math.random() * 0.65;

      const roll = Math.random();
      if (roll < 0.28 && this.distance > 35) {
        // Overhead dangling theatre wire (Slide under!)
        this.obstacles.push({
          id: this.entityIdSeq++,
          x: this.width + 80,
          kind: 'wire',
          w: 92 * this.scale,
          h: 66 * this.scale,
          altitude: 'overhead',
          hit: false,
          sparkTimer: 0,
        });
      } else if (roll < 0.56) {
        this.obstacles.push({
          id: this.entityIdSeq++,
          x: this.width + 80,
          kind: 'trashcan',
          w: 50 * this.scale,
          h: 52 * this.scale,
          altitude: 'ground',
          hit: false,
          sparkTimer: 0,
        });
      } else if (roll < 0.8) {
        this.obstacles.push({
          id: this.entityIdSeq++,
          x: this.width + 80,
          kind: 'barricade',
          w: 62 * this.scale,
          h: 50 * this.scale,
          altitude: 'ground',
          hit: false,
          sparkTimer: 0,
        });
      } else {
        this.obstacles.push({
          id: this.entityIdSeq++,
          x: this.width + 80,
          kind: 'boombox',
          w: 56 * this.scale,
          h: 40 * this.scale,
          altitude: 'ground',
          hit: false,
          sparkTimer: 0,
        });
      }
    }

    this.nextPickupTimer -= dt;
    if (this.nextPickupTimer <= 0) {
      this.nextPickupTimer = 1.6 + Math.random() * 1.4;
      const r = Math.random();
      const kind: Pickup['kind'] =
        r < 0.24 && this.screamEnergy < 80
          ? 'megaphone'
          : r < 0.36
            ? 'coffee'
            : 'tape';
      const yOffset = (Math.random() < 0.48 ? 46 : 122) * this.scale;
      this.pickups.push({
        id: this.entityIdSeq++,
        x: this.width + 120,
        yOffset,
        kind,
        bobSeed: Math.random() * 6.28,
        collected: false,
      });
    }
  }

  private getRandHurtbox() {
    const sliding = this.randSlideTimer > 0 && this.randGrounded;
    const h = (sliding ? 42 : 94) * this.scale;
    const w = (sliding ? 56 : 32) * this.scale;
    return {
      left: this.randX - w * 0.45,
      right: this.randX + w * 0.45,
      bottom: this.groundY - this.randY,
      top: this.groundY - this.randY - h,
    };
  }

  private updateObstacles(dt: number): void {
    const rb = this.getRandHurtbox();
    for (const o of this.obstacles) {
      o.x -= this.speed * dt;
      if (o.kind === 'boombox') {
        o.sparkTimer += dt;
        if (o.sparkTimer > 0.14) {
          o.sparkTimer = 0;
          this.spawnParticle({
            x: o.x + o.w * 0.5,
            y: this.groundY - o.h,
            vx: -this.speed * 0.3 + (Math.random() - 0.5) * 90,
            vy: -90 - Math.random() * 80,
            size: 2.8 * this.scale,
            color: '#fbbf24',
            alpha: 0.9,
            life: 0.26,
            maxLife: 0.26,
            kind: 'spark',
          });
        }
      }

      if (o.hit || this.randInvulnTimer > 0) continue;

      const pad = 7 * this.scale;
      const oLeft = o.x + pad;
      const oRight = o.x + o.w - pad;
      const oBottom = o.altitude === 'ground' ? this.groundY : this.groundY - 56 * this.scale;
      const oTop = oBottom - o.h + pad;

      const overlap =
        rb.right > oLeft && rb.left < oRight && rb.bottom > oTop && rb.top < oBottom;
      if (overlap) {
        o.hit = true;
        this.applyStumble(o.x + o.w * 0.5, (oTop + oBottom) * 0.5);
      }
    }
    this.obstacles = this.obstacles.filter((o) => o.x + o.w > -100);
  }

  private applyStumble(hx: number, hy: number): void {
    this.randStumbleTimer = 0.65;
    this.randInvulnTimer = 0.95;
    this.pursuerGap = Math.max(0, this.pursuerGap - 22);
    this.combo = 1;
    this.comboTimer = 0;
    this.hitstopTimer = 0.048;
    this.shakeMag = Math.max(this.shakeMag, 12);
    this.screamMouthTimer = 0.6;
    this.audio.playStumble();
    this.audio.playScream('small');
    this.spawnDustBurst(hx, hy, 14, '#f87171');
    this.spawnComicPop(this.randX + 12 * this.scale, this.groundY - 130 * this.scale, 'WHOA—!', '#fef2f2', '#b91c1c', 1.15);
    this.emitHud(true);
  }

  private updateHats(dt: number): void {
    const rb = this.getRandHurtbox();
    for (const h of this.hats) {
      h.x += h.vx * dt;
      h.rot += dt * (h.deflected ? -22 : 18);
      h.life -= dt;

      if (h.deflected) continue;

      const r = 18 * this.scale;
      const hy = this.groundY - h.yOffset;
      const hitRand =
        this.randInvulnTimer <= 0 &&
        rb.right > h.x - r &&
        rb.left < h.x + r &&
        rb.bottom > hy - r * 0.65 &&
        rb.top < hy + r * 0.65;
      if (hitRand) {
        h.life = 0;
        this.applyStumble(h.x, hy);
        continue;
      }

      // If hat zips past Rand, slight score bonus!
      if (h.x > this.width + 80) {
        h.life = 0;
      }
    }
    this.hats = this.hats.filter((h) => h.life > 0 && h.x > -120 && h.x < this.width + 140);
  }

  private updatePickups(dt: number): void {
    const rb = this.getRandHurtbox();
    for (const p of this.pickups) {
      p.x -= this.speed * dt;
      if (p.collected) continue;
      const py = this.groundY - p.yOffset + Math.sin(this.worldTime * 5 + p.bobSeed) * 6 * this.scale;
      const r = 24 * this.scale;
      if (rb.right > p.x - r && rb.left < p.x + r && rb.bottom > py - r && rb.top < py + r) {
        p.collected = true;
        this.audio.playCollect(p.kind);
        if (p.kind === 'tape') {
          this.combo = Math.min(8, this.combo + 1);
          this.maxCombo = Math.max(this.maxCombo, this.combo);
          this.comboTimer = 4.2;
          const pts = 100 * this.combo;
          this.score += pts;
          this.screamEnergy = Math.min(100, this.screamEnergy + 8);
          this.spawnDustBurst(p.x, py, 9, '#fbbf24');
          this.spawnComicPop(p.x, py - 18 * this.scale, `+${pts}`, '#111827', '#fbbf24', 0.85);
        } else if (p.kind === 'megaphone') {
          this.screamEnergy = Math.min(100, this.screamEnergy + 55);
          this.score += 180;
          this.spawnDustBurst(p.x, py, 12, '#38bdf8');
          this.spawnComicPop(p.x, py - 24 * this.scale, 'MAX SCREAM!', '#082f49', '#38bdf8', 0.96);
        } else {
          this.speedBoostTimer = 3.2;
          this.pursuerGap = Math.min(100, this.pursuerGap + 18);
          this.score += 220;
          this.spawnDustBurst(p.x, py, 14, '#34d399');
          this.spawnComicPop(p.x, py - 24 * this.scale, 'TURBO RUN!', '#064e3b', '#34d399', 1.0);
        }
        this.emitHud(true);
      }
    }
    this.pickups = this.pickups.filter((p) => !p.collected && p.x > -80);
  }

  private updateScreamWaves(dt: number): void {
    for (const w of this.screamWaves) {
      w.x += w.vx * dt;
      w.radius = Math.min(w.maxRadius, w.radius + 260 * this.scale * dt);
      w.alpha -= dt * 1.45;

      // Deflect any spinning hat projectile caught in the sonic scream!
      for (const h of this.hats) {
        if (h.deflected) continue;
        const hy = this.groundY - h.yOffset;
        if (Math.abs(h.x - w.x) < w.radius * 0.72 && Math.abs(hy - w.y) < w.radius * 0.95) {
          h.deflected = true;
          h.vx = -620 * this.scale;
          this.hatsDeflected += 1;
          this.score += 150;
          this.hitstopTimer = 0.035;
          this.audio.playDeflect();
          this.spawnDustBurst(h.x, hy, 12, '#fef08a');
          this.spawnComicPop(h.x, hy - 28 * this.scale, 'DEFLECT!', '#111827', '#fef08a', 0.92);
        }
      }

      // Blast the pursuer back!
      if (!w.hitPursuer && w.x <= this.pursuerDisplayX + 34 * this.scale && w.x >= this.pursuerDisplayX - 75 * this.scale) {
        w.hitPursuer = true;
        this.pursuerGap = Math.min(100, this.pursuerGap + 30);
        this.pursuerAction = 'stunned';
        this.pursuerActionTimer = 1.15;
        this.pursuerStunSpin = 0;
        this.score += 200;
        this.hitstopTimer = 0.055;
        this.shakeMag = Math.max(this.shakeMag, 14);
        this.posterShake = 1.0;

        const quip = PURSUER_QUIPS[Math.floor(Math.random() * PURSUER_QUIPS.length)];
        this.spawnComicPop(
          this.pursuerDisplayX,
          this.groundY - 148 * this.scale,
          quip,
          '#ffffff',
          '#e11d48',
          1.2,
        );
        this.spawnDustBurst(this.pursuerDisplayX, this.groundY - 68 * this.scale, 18, '#fef3c7');
        this.emitHud(true);
      }
    }
    this.screamWaves = this.screamWaves.filter((w) => w.alpha > 0.02 && w.x > -180);
  }

  private updateParticles(dt: number): void {
    for (const p of this.particles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'drop' || p.kind === 'spark') {
        p.vy += 420 * dt;
      }
      p.alpha = Math.max(0, p.life / p.maxLife);
    }
    this.particles = this.particles.filter((p) => p.life > 0);
  }

  private updateComicPops(dt: number): void {
    for (const c of this.comicPops) {
      c.life -= dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.vy *= 0.94;
    }
    this.comicPops = this.comicPops.filter((c) => c.life > 0);
  }

  private handleCaught(): void {
    this.mode = 'GAME_OVER';
    this.audio.playCaught();
    this.shakeMag = 18;
    this.spawnComicPop(this.randX, this.groundY - 145 * this.scale, 'CAUGHT!!', '#fff', '#dc2626', 1.45);
    this.spawnDustBurst(this.randX, this.groundY - 60 * this.scale, 26, '#e11d48');

    const finalDist = Math.floor(this.distance);
    const finalScore = Math.floor(this.score);
    const isNewBest = finalDist > this.bestDistance || finalScore > this.bestScore;
    if (finalDist > this.bestDistance) this.bestDistance = finalDist;
    if (finalScore > this.bestScore) this.bestScore = finalScore;
    saveBestStats(this.bestDistance, this.bestScore);

    this.emitHud(true);
    this.callbacks.onGameOver({
      distance: finalDist,
      bestDistance: this.bestDistance,
      score: finalScore,
      bestScore: this.bestScore,
      maxCombo: this.maxCombo,
      screamsCount: this.screamsCount,
      postersPassed: this.postersPassed,
      hatsDeflected: this.hatsDeflected,
      isNewBest,
    });
  }

  private spawnParticle(p: Particle): void {
    if (this.particles.length > 220) return;
    this.particles.push(p);
  }

  private spawnDustBurst(x: number, y: number, count: number, color: string): void {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (60 + Math.random() * 190) * this.scale;
      this.spawnParticle({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 45,
        size: (2.5 + Math.random() * 3.5) * this.scale,
        color,
        alpha: 1,
        life: 0.25 + Math.random() * 0.25,
        maxLife: 0.5,
        kind: i % 2 === 0 ? 'spark' : 'glitter',
      });
    }
  }

  private spawnComicPop(
    x: number,
    y: number,
    text: string,
    color: string,
    bg: string,
    scale: number,
  ): void {
    if (this.comicPops.length > 10) {
      this.comicPops.shift();
    }
    this.comicPops.push({
      x,
      y,
      vx: -38 + (Math.random() - 0.5) * 28,
      vy: -65,
      text,
      color,
      bg,
      scale,
      rot: (Math.random() - 0.5) * 0.2,
      life: 0.85,
      maxLife: 0.85,
    });
  }

  private emitHud(force: boolean): void {
    if (!force && this.mode === 'PAUSED') return;
    this.callbacks.onHud({
      mode: this.mode,
      distance: Math.floor(this.distance),
      bestDistance: this.bestDistance,
      score: Math.floor(this.score),
      bestScore: this.bestScore,
      combo: this.combo,
      maxCombo: this.maxCombo,
      screamEnergy: Math.round(this.screamEnergy),
      screamCost: SCREAM_COST,
      pursuerGap: Math.round(this.pursuerGap),
      pursuerGapMeters: Math.max(0, Math.round(this.pursuerGap * 0.22)),
      screamsCount: this.screamsCount,
      postersPassed: this.postersPassed,
      hatsDeflected: this.hatsDeflected,
      speedBoostActive: this.speedBoostTimer > 0,
      muted: this.audio.isMuted(),
    });
  }

  // ==================== RENDERING ====================

  private render(): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // Camera shake offset
    const sx = this.shakeMag > 0.2 ? (Math.random() - 0.5) * this.shakeMag * 2 : 0;
    const sy = this.shakeMag > 0.2 ? (Math.random() - 0.5) * this.shakeMag * 1.4 : 0;
    ctx.translate(sx, sy);

    this.drawSkyAndMoon(ctx);
    this.drawSkyline(ctx);
    this.drawBuildingsWithPosters(ctx);
    this.drawStreetAndSidewalk(ctx);
    this.drawLampPosts(ctx);

    // Gameplay objects
    this.drawPickups(ctx);
    this.drawObstacles(ctx);
    this.drawScreamWaves(ctx);
    this.drawPursuer(ctx);
    this.drawRand(ctx);
    this.drawHats(ctx);
    this.drawParticles(ctx);
    this.drawComicPops(ctx);

    // Atmospheric rain & foreground vignette
    this.drawRain(ctx);
    this.drawAtmosphereOverlays(ctx);

    ctx.restore();
  }

  private drawSkyAndMoon(ctx: CanvasRenderingContext2D): void {
    const sky = ctx.createLinearGradient(0, 0, 0, this.groundY);
    sky.addColorStop(0, '#090b17');
    sky.addColorStop(0.5, '#151830');
    sky.addColorStop(0.85, '#271a30');
    sky.addColorStop(1, '#361b29');
    ctx.fillStyle = sky;
    ctx.fillRect(-30, -30, this.width + 60, this.groundY + 50);

    // Lightning sky flash
    if (this.lightningFlash > 0.02) {
      ctx.fillStyle = `rgba(226, 232, 240, ${this.lightningFlash * 0.26})`;
      ctx.fillRect(0, 0, this.width, this.groundY);
    }

    // Subtle stars near zenith
    ctx.fillStyle = 'rgba(248, 250, 252, 0.48)';
    for (let i = 0; i < 26; i++) {
      const px = ((i * 197.3) % this.width);
      const py = ((i * 83.7) % (this.groundY * 0.42));
      const twinkle = 0.5 + 0.5 * Math.sin(this.worldTime * 2 + i);
      ctx.globalAlpha = 0.25 + twinkle * 0.45;
      ctx.fillRect(px, py, 2, 2);
    }
    ctx.globalAlpha = 1;

    // Giant moody harvest moon
    const moonX = this.width * 0.74;
    const moonY = this.height * 0.22;
    const moonR = Math.max(46, Math.min(82, this.height * 0.11));

    const halo = ctx.createRadialGradient(moonX, moonY, moonR * 0.4, moonX, moonY, moonR * 3.1);
    halo.addColorStop(0, 'rgba(251, 191, 36, 0.34)');
    halo.addColorStop(0.45, 'rgba(225, 29, 72, 0.09)');
    halo.addColorStop(1, 'rgba(9, 11, 23, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(moonX, moonY, moonR * 3.1, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fde68a';
    ctx.beginPath();
    ctx.arc(moonX, moonY, moonR, 0, Math.PI * 2);
    ctx.fill();

    // Subtle moon craters
    ctx.fillStyle = 'rgba(180, 130, 50, 0.18)';
    ctx.beginPath();
    ctx.arc(moonX - moonR * 0.25, moonY - moonR * 0.18, moonR * 0.2, 0, Math.PI * 2);
    ctx.arc(moonX + moonR * 0.22, moonY + moonR * 0.22, moonR * 0.15, 0, Math.PI * 2);
    ctx.fill();

    // Drifting storm cloud bands
    ctx.fillStyle = 'rgba(15, 17, 32, 0.56)';
    for (let i = 0; i < 4; i++) {
      const cx = ((this.width + 420) - ((this.worldTime * (12 + i * 4) + i * 360) % (this.width + 460))) - 120;
      const cy = moonY + (i - 1.5) * 44;
      ctx.beginPath();
      ctx.ellipse(cx, cy, 130 + i * 24, 22, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawSkyline(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = '#0e1122';
    for (const s of this.skyline) {
      ctx.fillRect(s.x, this.groundY - s.h, s.w, s.h);
      if (s.spire) {
        ctx.beginPath();
        ctx.moveTo(s.x + s.w * 0.35, this.groundY - s.h);
        ctx.lineTo(s.x + s.w * 0.5, this.groundY - s.h - 46);
        ctx.lineTo(s.x + s.w * 0.65, this.groundY - s.h);
        ctx.fill();
      }
    }
  }

  private drawBuildingsWithPosters(ctx: CanvasRenderingContext2D): void {
    const sidewalkTop = this.groundY - 14 * this.scale;

    for (const b of this.buildings) {
      const by = sidewalkTop - b.h;

      // Building facade
      ctx.fillStyle = b.tone;
      ctx.fillRect(b.x, by, b.w, b.h);

      // Cornice & side trim
      ctx.fillStyle = b.trimTone;
      ctx.fillRect(b.x - 4, by, b.w + 8, 12 * this.scale);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
      ctx.fillRect(b.x + b.w - 8, by, 8, b.h);

      // Subtle brickwork bands
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.03)';
      ctx.lineWidth = 1;
      for (let ry = by + 28 * this.scale; ry < sidewalkTop; ry += 26 * this.scale) {
        ctx.beginPath();
        ctx.moveTo(b.x, ry);
        ctx.lineTo(b.x + b.w, ry);
        ctx.stroke();
      }

      // Windows behind posters
      const ww = 24 * this.scale;
      const wh = 34 * this.scale;
      const gapX = b.w / (b.windowsCols + 0.5);
      const gapY = (b.h - 48 * this.scale) / Math.max(1, b.windowsRows);
      for (let r = 0; r < b.windowsRows; r++) {
        for (let c = 0; c < b.windowsCols; c++) {
          const lit = b.windowLitMask[r * b.windowsCols + c];
          const wx = b.x + 22 * this.scale + c * gapX;
          const wy = by + 30 * this.scale + r * gapY;
          ctx.fillStyle = lit ? 'rgba(245, 180, 75, 0.28)' : 'rgba(8, 10, 18, 0.65)';
          ctx.fillRect(wx, wy, ww, wh);
          ctx.fillStyle = b.trimTone;
          ctx.fillRect(wx - 2, wy + wh, ww + 4, 4);
        }
      }

      // Optional fire escape silhouettes
      if (b.hasFireEscape) {
        ctx.strokeStyle = 'rgba(12, 14, 24, 0.65)';
        ctx.lineWidth = 2;
        const fx = b.x + b.w * 0.68;
        ctx.strokeRect(fx, by + b.h * 0.28, 38 * this.scale, 10 * this.scale);
        ctx.strokeRect(fx, by + b.h * 0.58, 38 * this.scale, 10 * this.scale);
        ctx.beginPath();
        ctx.moveTo(fx + 38 * this.scale, by + b.h * 0.28);
        ctx.lineTo(fx, by + b.h * 0.58);
        ctx.stroke();
      }

      // Glowing ground-floor storefront marquee bar
      ctx.fillStyle = '#0f1220';
      ctx.fillRect(b.x + 8 * this.scale, sidewalkTop - 48 * this.scale, b.w - 16 * this.scale, 48 * this.scale);
      ctx.fillStyle = b.accent;
      ctx.globalAlpha = 0.72;
      ctx.fillRect(b.x + 8 * this.scale, sidewalkTop - 52 * this.scale, b.w - 16 * this.scale, 4 * this.scale);
      ctx.globalAlpha = 1;

      // ---- EVERY BUILDING HAS SCARE POSTERS ----
      for (const p of b.posters) {
        const rattleX = this.posterShake > 0.05 ? Math.sin(this.worldTime * 55 + p.flickerSeed) * 6 * this.posterShake : 0;
        const rattleRot = this.posterShake > 0.05 ? Math.sin(this.worldTime * 42 + p.flickerSeed) * 0.045 * this.posterShake : 0;
        const px = b.x + p.rx + rattleX;
        const py = sidewalkTop + p.ry;

        ctx.save();
        ctx.translate(px + p.w * 0.5, py + p.h * 0.5);
        ctx.rotate(p.tilt + rattleRot);

        // Billboard steel stilts
        if (p.style === 'billboard') {
          ctx.fillStyle = '#151828';
          ctx.fillRect(-p.w * 0.36, p.h * 0.5, 8 * this.scale, 18 * this.scale);
          ctx.fillRect(p.w * 0.36 - 8 * this.scale, p.h * 0.5, 8 * this.scale, 18 * this.scale);
        }

        // Glow behind lightbox / billboard posters
        const flicker = 0.85 + 0.15 * Math.sin(this.worldTime * 6 + p.flickerSeed);
        if (p.style === 'lightbox' || p.style === 'billboard') {
          ctx.shadowColor = p.eyeFlash > 0.25 ? '#f59e0b' : '#e11d48';
          ctx.shadowBlur = (p.style === 'billboard' ? 18 : 11) * (flicker + p.eyeFlash * 0.8);
        }

        // Frame
        ctx.fillStyle = p.style === 'wheatpaste' ? '#ebe4d8' : '#11131f';
        ctx.fillRect(-p.w * 0.5 - 4, -p.h * 0.5 - 4, p.w + 8, p.h + 8);
        ctx.shadowBlur = 0;

        // Draw generated scary portrait image (with crisp vector fallback)
        const img = this.posterImages[p.key];
        if (img && this.posterLoaded[p.key]) {
          ctx.drawImage(img, -p.w * 0.5, -p.h * 0.5, p.w, p.h);
        } else {
          // Vector fallback poster so zero blank frames ever appear
          ctx.fillStyle = '#181020';
          ctx.fillRect(-p.w * 0.5, -p.h * 0.5, p.w, p.h);
          ctx.fillStyle = '#e11d48';
          ctx.beginPath();
          ctx.ellipse(0, -p.h * 0.16, p.w * 0.34, p.h * 0.08, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#09090b';
          ctx.fillRect(-p.w * 0.2, -p.h * 0.32, p.w * 0.4, p.h * 0.16);
          ctx.fillStyle = '#fde047';
          ctx.beginPath();
          ctx.arc(-p.w * 0.08, -p.h * 0.06, 4, 0, Math.PI * 2);
          ctx.arc(p.w * 0.08, -p.h * 0.06, 4, 0, Math.PI * 2);
          ctx.fill();
        }

        // Tape corners on wheat-paste street posters
        if (p.style === 'wheatpaste') {
          ctx.fillStyle = 'rgba(245, 232, 199, 0.72)';
          ctx.fillRect(-p.w * 0.5 - 6, -p.h * 0.5 - 3, 18, 7);
          ctx.fillRect(p.w * 0.5 - 12, -p.h * 0.5 - 3, 18, 7);
        } else {
          // Neon rim border
          ctx.strokeStyle = p.eyeFlash > 0.3 ? '#fde047' : b.accent;
          ctx.lineWidth = 2.5;
          ctx.globalAlpha = 0.75 * flicker + p.eyeFlash * 0.25;
          ctx.strokeRect(-p.w * 0.5 - 3, -p.h * 0.5 - 3, p.w + 6, p.h + 6);
          ctx.globalAlpha = 1;
        }

        // Eerie eye-flash glint on lightning or as Rand sprints past!
        if (p.eyeFlash > 0.12) {
          ctx.fillStyle = `rgba(255, 230, 120, ${p.eyeFlash * 0.32})`;
          ctx.fillRect(-p.w * 0.5, -p.h * 0.5, p.w, p.h);
          ctx.fillStyle = `rgba(254, 240, 138, ${p.eyeFlash * 0.9})`;
          const ey = -p.h * (p.key === 'billboard' ? 0.02 : 0.16);
          ctx.beginPath();
          ctx.arc(-p.w * 0.08, ey, 4 * this.scale, 0, Math.PI * 2);
          ctx.arc(p.w * 0.08, ey, 4 * this.scale, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.restore();
      }
    }
  }

  private drawStreetAndSidewalk(ctx: CanvasRenderingContext2D): void {
    const sidewalkTop = this.groundY - 14 * this.scale;

    // Wet sidewalk curb
    ctx.fillStyle = '#242736';
    ctx.fillRect(0, sidewalkTop, this.width, 16 * this.scale);
    ctx.fillStyle = '#33384d';
    ctx.fillRect(0, sidewalkTop, this.width, 3);

    // Wet rain-slicked asphalt road
    const roadGrad = ctx.createLinearGradient(0, this.groundY, 0, this.height);
    roadGrad.addColorStop(0, '#141724');
    roadGrad.addColorStop(0.5, '#0f121d');
    roadGrad.addColorStop(1, '#080912');
    ctx.fillStyle = roadGrad;
    ctx.fillRect(0, this.groundY, this.width, this.height - this.groundY + 30);

    // Scrolling dashed road center stripes
    const stripePeriod = 110 * this.scale;
    const stripeOffset = (this.worldTime * this.speed) % stripePeriod;
    ctx.fillStyle = 'rgba(245, 198, 92, 0.34)';
    for (let x = -stripeOffset; x < this.width + stripePeriod; x += stripePeriod) {
      ctx.fillRect(x, this.groundY + 30 * this.scale, 54 * this.scale, 5 * this.scale);
    }

    // Subtle puddle reflection shimmers of crimson & amber neon
    const refOffset = (this.worldTime * this.speed * 0.85) % (280 * this.scale);
    for (let x = -refOffset; x < this.width + 280 * this.scale; x += 280 * this.scale) {
      const grad = ctx.createLinearGradient(x, this.groundY, x + 120 * this.scale, this.groundY + 60 * this.scale);
      grad.addColorStop(0, 'rgba(225, 29, 72, 0.14)');
      grad.addColorStop(0.5, 'rgba(245, 158, 11, 0.12)');
      grad.addColorStop(1, 'rgba(225, 29, 72, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(x, this.groundY + 4, 130 * this.scale, this.height - this.groundY);
    }
  }

  private drawLampPosts(ctx: CanvasRenderingContext2D): void {
    const sidewalkTop = this.groundY - 14 * this.scale;
    const poleH = 215 * this.scale;

    for (const l of this.lamps) {
      const flicker = 0.9 + 0.1 * Math.sin(this.worldTime * 8 + l.flickerSeed);
      const topY = sidewalkTop - poleH;

      // Pole
      ctx.fillStyle = '#0e101c';
      ctx.fillRect(l.x - 4 * this.scale, topY, 8 * this.scale, poleH);
      ctx.fillRect(l.x - 4 * this.scale, topY, 32 * this.scale, 6 * this.scale);

      // Warm sodium glow cone on street
      const cone = ctx.createLinearGradient(l.x + 22 * this.scale, topY, l.x + 22 * this.scale, this.groundY + 18);
      cone.addColorStop(0, `rgba(251, 191, 36, ${0.34 * flicker})`);
      cone.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.fillStyle = cone;
      ctx.beginPath();
      ctx.moveTo(l.x + 12 * this.scale, topY + 6);
      ctx.lineTo(l.x + 34 * this.scale, topY + 6);
      ctx.lineTo(l.x + 120 * this.scale, this.groundY + 18);
      ctx.lineTo(l.x - 74 * this.scale, this.groundY + 18);
      ctx.closePath();
      ctx.fill();

      // Bulb
      ctx.fillStyle = '#fef3c7';
      ctx.beginPath();
      ctx.ellipse(l.x + 24 * this.scale, topY + 7 * this.scale, 9 * this.scale, 4 * this.scale, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawPickups(ctx: CanvasRenderingContext2D): void {
    for (const p of this.pickups) {
      if (p.collected) continue;
      const py = this.groundY - p.yOffset + Math.sin(this.worldTime * 5 + p.bobSeed) * 6 * this.scale;
      ctx.save();
      ctx.translate(p.x, py);
      const s = this.scale;

      // Subtle glow halo
      ctx.fillStyle =
        p.kind === 'megaphone'
          ? 'rgba(56, 189, 248, 0.25)'
          : p.kind === 'coffee'
            ? 'rgba(52, 211, 153, 0.25)'
            : 'rgba(251, 191, 36, 0.25)';
      ctx.beginPath();
      ctx.arc(0, 0, 22 * s, 0, Math.PI * 2);
      ctx.fill();

      if (p.kind === 'tape') {
        // Golden 80s cassette tape
        ctx.fillStyle = '#fbbf24';
        ctx.strokeStyle = '#111827';
        ctx.lineWidth = 2;
        ctx.fillRect(-15 * s, -10 * s, 30 * s, 20 * s);
        ctx.strokeRect(-15 * s, -10 * s, 30 * s, 20 * s);
        ctx.fillStyle = '#111827';
        ctx.beginPath();
        ctx.arc(-6 * s, 0, 4 * s, 0, Math.PI * 2);
        ctx.arc(6 * s, 0, 4 * s, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'megaphone') {
        // Blue-white sonic megaphone
        ctx.fillStyle = '#38bdf8';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-14 * s, -5 * s);
        ctx.lineTo(12 * s, -13 * s);
        ctx.lineTo(12 * s, 13 * s);
        ctx.lineTo(-14 * s, 5 * s);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(-10 * s, 4 * s, 6 * s, 10 * s);
      } else {
        // Speed boost energy cup
        ctx.fillStyle = '#34d399';
        ctx.strokeStyle = '#064e3b';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-11 * s, -10 * s);
        ctx.lineTo(11 * s, -10 * s);
        ctx.lineTo(8 * s, 12 * s);
        ctx.lineTo(-8 * s, 12 * s);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fef3c7';
        ctx.fillRect(-12 * s, -14 * s, 24 * s, 5 * s);
      }
      ctx.restore();
    }
  }

  private drawObstacles(ctx: CanvasRenderingContext2D): void {
    const s = this.scale;
    for (const o of this.obstacles) {
      ctx.save();
      if (o.kind === 'trashcan') {
        ctx.translate(o.x + o.w * 0.5, this.groundY);
        ctx.fillStyle = '#475569';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 2;
        ctx.fillRect(-o.w * 0.44, -o.h, o.w * 0.88, o.h);
        ctx.strokeRect(-o.w * 0.44, -o.h, o.w * 0.88, o.h);
        // Ribs
        ctx.strokeStyle = '#334155';
        ctx.beginPath();
        ctx.moveTo(-o.w * 0.2, -o.h + 6);
        ctx.lineTo(-o.w * 0.2, -4);
        ctx.moveTo(o.w * 0.2, -o.h + 6);
        ctx.lineTo(o.w * 0.2, -4);
        ctx.stroke();
        // Tilted lid
        ctx.fillStyle = '#64748b';
        ctx.save();
        ctx.translate(-o.w * 0.3, -o.h);
        ctx.rotate(-0.28);
        ctx.fillRect(-8 * s, -6 * s, o.w * 0.96, 8 * s);
        ctx.restore();
      } else if (o.kind === 'barricade') {
        ctx.translate(o.x, this.groundY);
        // Steel legs
        ctx.fillStyle = '#334155';
        ctx.fillRect(6 * s, -o.h, 6 * s, o.h);
        ctx.fillRect(o.w - 12 * s, -o.h, 6 * s, o.h);
        // Yellow/black striped board
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(0, -o.h, o.w, 18 * s);
        ctx.fillStyle = '#111827';
        for (let sx = 4 * s; sx < o.w - 8 * s; sx += 16 * s) {
          ctx.beginPath();
          ctx.moveTo(sx, -o.h);
          ctx.lineTo(sx + 8 * s, -o.h);
          ctx.lineTo(sx + 2 * s, -o.h + 18 * s);
          ctx.lineTo(sx - 6 * s, -o.h + 18 * s);
          ctx.closePath();
          ctx.fill();
        }
        // Flashing warning bulb
        const blink = Math.sin(this.worldTime * 12) > 0;
        ctx.fillStyle = blink ? '#ef4444' : '#7f1d1d';
        ctx.beginPath();
        ctx.arc(o.w * 0.5, -o.h - 6 * s, 5 * s, 0, Math.PI * 2);
        ctx.fill();
      } else if (o.kind === 'boombox') {
        ctx.translate(o.x, this.groundY);
        ctx.fillStyle = '#1e293b';
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 2;
        ctx.fillRect(0, -o.h, o.w, o.h);
        ctx.strokeRect(0, -o.h, o.w, o.h);
        ctx.fillStyle = '#090b14';
        ctx.beginPath();
        ctx.arc(14 * s, -o.h * 0.44, 10 * s, 0, Math.PI * 2);
        ctx.arc(o.w - 14 * s, -o.h * 0.44, 10 * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#e11d48';
        ctx.beginPath();
        ctx.arc(14 * s, -o.h * 0.44, 6 * s, 0, Math.PI * 2);
        ctx.arc(o.w - 14 * s, -o.h * 0.44, 6 * s, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        // Overhead dangling theatre banner/wire (Slide under!)
        const bottom = this.groundY - 56 * s;
        const top = bottom - o.h;
        // Support wires going upward off-screen
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(o.x + 12 * s, 0);
        ctx.lineTo(o.x + 12 * s, top);
        ctx.moveTo(o.x + o.w - 12 * s, 0);
        ctx.lineTo(o.x + o.w - 12 * s, top);
        ctx.stroke();

        // Hazard banner panel
        ctx.fillStyle = '#881337';
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 2.5;
        ctx.fillRect(o.x, top, o.w, o.h);
        ctx.strokeRect(o.x, top, o.w, o.h);

        // Downward chevron hazard indicator (clearly reads: SLIDE!)
        ctx.fillStyle = '#fef3c7';
        ctx.font = `700 ${Math.round(13 * s)}px "Space Mono", monospace`;
        ctx.textAlign = 'center';
        ctx.fillText('DUCK ↓', o.x + o.w * 0.5, bottom - 26 * s);

        // Hanging glowing marquee bulbs along bottom edge
        for (let bx = o.x + 14 * s; bx < o.x + o.w - 8 * s; bx += 18 * s) {
          ctx.fillStyle = '#fde047';
          ctx.beginPath();
          ctx.arc(bx, bottom - 6 * s, 3.2 * s, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }
  }

  private drawScreamWaves(ctx: CanvasRenderingContext2D): void {
    for (const w of this.screamWaves) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, w.alpha);
      // Triple curved sonic shockwave arcs shooting LEFT toward pursuer
      for (let i = 0; i < 3; i++) {
        ctx.strokeStyle = i === 0 ? '#fef3c7' : i === 1 ? '#fbbf24' : '#e11d48';
        ctx.lineWidth = (7 - i * 1.8) * this.scale;
        ctx.beginPath();
        ctx.arc(w.x + i * 18 * this.scale, w.y, w.radius - i * 8 * this.scale, Math.PI * 0.62, Math.PI * 1.38);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  /** Draw the terrifyingly iconic fedora-wearing gloved pursuer chasing Rand. */
  private drawPursuer(ctx: CanvasRenderingContext2D): void {
    const s = this.scale;
    const x = this.pursuerDisplayX;
    const bob =
      this.pursuerAction === 'lunge'
        ? -6 * s
        : Math.abs(Math.sin(this.pursuerRunCycle)) * -9 * s;
    const y = this.groundY + bob;

    ctx.save();
    ctx.translate(x, y);

    // Ground shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
    ctx.beginPath();
    ctx.ellipse(0, -bob, 30 * s, 8 * s, 0, 0, Math.PI * 2);
    ctx.fill();

    // Spotlight rim glow behind pursuer
    const dangerGlow = ctx.createRadialGradient(0, -68 * s, 12 * s, 0, -68 * s, 90 * s);
    dangerGlow.addColorStop(0, this.pursuerAction === 'lunge_windup' ? 'rgba(251, 191, 36, 0.42)' : 'rgba(225, 29, 72, 0.28)');
    dangerGlow.addColorStop(1, 'rgba(225, 29, 72, 0)');
    ctx.fillStyle = dangerGlow;
    ctx.beginPath();
    ctx.arc(0, -68 * s, 90 * s, 0, Math.PI * 2);
    ctx.fill();

    // Spin if stunned by Rand's scream!
    if (this.pursuerAction === 'stunned') {
      ctx.translate(0, -54 * s);
      ctx.rotate(Math.sin(this.pursuerStunSpin) * 0.35);
      ctx.scale(Math.cos(this.pursuerStunSpin) < 0 ? -1 : 1, 1);
      ctx.translate(0, 54 * s);
    }

    // Dynamic lean angle (classic dramatic forward lean during sprint/glide!)
    const lean =
      this.pursuerAction === 'lunge'
        ? 0.44
        : this.pursuerAction === 'lunge_windup'
          ? -0.14
          : 0.22;
    ctx.rotate(lean);

    // Legs (black cropped trousers + bright white socks + shiny black loafers!)
    const swing = this.pursuerAction === 'lunge' ? 0.15 : Math.sin(this.pursuerRunCycle) * 0.85;
    for (const dir of [-1, 1]) {
      ctx.save();
      ctx.translate(0, -46 * s);
      ctx.rotate(swing * dir);
      ctx.strokeStyle = '#0f1018';
      ctx.lineWidth = 10 * s;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, 32 * s);
      ctx.stroke();
      // White socks pop sharply against dark street!
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 8 * s;
      ctx.beginPath();
      ctx.moveTo(0, 31 * s);
      ctx.lineTo(0, 41 * s);
      ctx.stroke();
      // Black loafer
      ctx.fillStyle = '#09090b';
      ctx.fillRect(-4 * s, 40 * s, 18 * s, 7 * s);
      ctx.restore();
    }

    // Iconic red & black structured varsity/leather jacket
    ctx.fillStyle = '#b91c1c';
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-18 * s, -92 * s);
    ctx.lineTo(20 * s, -92 * s);
    ctx.lineTo(15 * s, -44 * s);
    ctx.lineTo(-14 * s, -44 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Black V-stripe & gold zipper trim
    ctx.fillStyle = '#09090b';
    ctx.beginPath();
    ctx.moveTo(-10 * s, -92 * s);
    ctx.lineTo(12 * s, -92 * s);
    ctx.lineTo(4 * s, -44 * s);
    ctx.lineTo(-4 * s, -44 * s);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(-1.5 * s, -88 * s, 3 * s, 42 * s);

    // Reaching arm with sparkling WHITE GLOVE!
    ctx.save();
    ctx.translate(10 * s, -82 * s);
    const armAng = this.pursuerAction === 'hat_windup' ? -1.1 : -0.18 + Math.sin(this.pursuerRunCycle) * 0.28;
    ctx.rotate(armAng);
    ctx.strokeStyle = '#b91c1c';
    ctx.lineWidth = 9 * s;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(36 * s, 4 * s);
    ctx.stroke();
    // Glittering white glove reaching straight for Rand!
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = '#ffffff';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.ellipse(40 * s, 4 * s, 9 * s, 7 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.restore();

    // Mysterious shadowed head
    ctx.fillStyle = '#181118';
    ctx.beginPath();
    ctx.arc(2 * s, -106 * s, 16 * s, 0, Math.PI * 2);
    ctx.fill();

    // Glowing menacing amber-red eyes under the fedora brim!
    ctx.fillStyle = this.pursuerAction === 'lunge_windup' || this.pursuerGap < 35 ? '#fde047' : '#ef4444';
    ctx.shadowColor = ctx.fillStyle;
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.ellipse(7 * s, -104 * s, 3.2 * s, 2.2 * s, -0.15, 0, Math.PI * 2);
    ctx.ellipse(14 * s, -104 * s, 2.6 * s, 2 * s, -0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    // Iconic tilted black fedora with crimson band
    ctx.save();
    ctx.translate(2 * s, -116 * s);
    ctx.rotate(0.18);
    // Brim
    ctx.fillStyle = '#09090b';
    ctx.strokeStyle = '#e11d48';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(2 * s, 0, 29 * s, 6 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Crown
    ctx.beginPath();
    ctx.moveTo(-14 * s, 0);
    ctx.lineTo(-10 * s, -22 * s);
    ctx.lineTo(12 * s, -19 * s);
    ctx.lineTo(15 * s, 0);
    ctx.closePath();
    ctx.fill();
    // Crimson ribbon
    ctx.fillStyle = '#e11d48';
    ctx.fillRect(-13 * s, -6 * s, 27 * s, 4 * s);
    ctx.restore();

    ctx.restore();
  }

  /** Draw Rand sprinting in panic, hair whipping, mouth wide open screaming! */
  private drawRand(ctx: CanvasRenderingContext2D): void {
    const s = this.scale;
    const sliding = this.randSlideTimer > 0 && this.randGrounded;
    const invulnBlink = this.randInvulnTimer > 0 && Math.floor(this.worldTime * 16) % 2 === 0;

    ctx.save();
    // Ground shadow
    const shadowScale = Math.max(0.45, 1 - this.randY / (260 * s));
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.beginPath();
    ctx.ellipse(this.randX, this.groundY, 24 * s * shadowScale, 6 * s * shadowScale, 0, 0, Math.PI * 2);
    ctx.fill();

    if (invulnBlink) {
      ctx.globalAlpha = 0.55;
    }

    const bob = this.randGrounded && !sliding ? Math.abs(Math.sin(this.randRunCycle)) * -8 * s : 0;
    ctx.translate(this.randX, this.groundY - this.randY + bob);
    ctx.scale(this.randSquashX, this.randSquashY);

    if (sliding) {
      // Sleek low slide pose!
      ctx.rotate(-1.08);
      ctx.translate(16 * s, 14 * s);
    } else {
      ctx.rotate(this.randGrounded ? 0.16 : 0.08);
    }

    // Flowing terrified dark ponytail whipping in the wind
    const whip = Math.sin(this.worldTime * 22) * 8 * s;
    ctx.strokeStyle = '#1e1b2e';
    ctx.lineWidth = 10 * s;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-8 * s, -96 * s);
    ctx.quadraticCurveTo(-32 * s, -104 * s + whip, -50 * s, -84 * s - whip * 0.6);
    ctx.stroke();

    // Pumping legs (dark jeans + bright coral-white sneakers!)
    const swing = !this.randGrounded ? 0.55 : sliding ? 0.35 : Math.sin(this.randRunCycle) * 1.05;
    for (const dir of [-1, 1]) {
      ctx.save();
      ctx.translate(0, -40 * s);
      ctx.rotate(swing * dir);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 9 * s;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, 32 * s);
      ctx.stroke();
      // Sneaker
      ctx.fillStyle = '#fef3c7';
      ctx.fillRect(-4 * s, 30 * s, 16 * s, 7 * s);
      ctx.fillStyle = '#14b8a6';
      ctx.fillRect(-4 * s, 34 * s, 16 * s, 3 * s);
      ctx.restore();
    }

    // High-contrast teal & warm-gold retro hoodie (instantly readable!)
    ctx.fillStyle = this.speedBoostTimer > 0 ? '#10b981' : '#0d9488';
    ctx.strokeStyle = '#042f2e';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-15 * s, -80 * s);
    ctx.lineTo(15 * s, -80 * s);
    ctx.lineTo(13 * s, -38 * s);
    ctx.lineTo(-14 * s, -38 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Gold varsity stripe across chest
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(-13 * s, -62 * s, 26 * s, 6 * s);

    // Flailing panicked arms
    const armWave = Math.sin(this.worldTime * 20) * 0.45;
    ctx.save();
    ctx.translate(6 * s, -72 * s);
    ctx.rotate(-0.6 + armWave);
    ctx.strokeStyle = '#0d9488';
    ctx.lineWidth = 8 * s;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(22 * s, -8 * s);
    ctx.stroke();
    ctx.fillStyle = '#f6c7a8';
    ctx.beginPath();
    ctx.arc(24 * s, -9 * s, 4.5 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Head
    ctx.fillStyle = '#f6c7a8';
    ctx.strokeStyle = '#1e1b2e';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(2 * s, -94 * s, 15 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Hair bangs
    ctx.fillStyle = '#1e1b2e';
    ctx.beginPath();
    ctx.arc(0, -98 * s, 15 * s, Math.PI * 0.95, Math.PI * 2.02);
    ctx.fill();

    // Wide panicked eyes looking back/sideways!
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(7 * s, -95 * s, 4.6 * s, 5.2 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#09090b';
    ctx.beginPath();
    ctx.arc(5.5 * s, -95 * s, 2.2 * s, 0, Math.PI * 2); // looking back at the pursuer!
    ctx.fill();

    // Expressive screaming mouth (always slightly open, HUGE during scream blast!)
    const screamingBig = this.screamMouthTimer > 0;
    ctx.fillStyle = '#7f1d1d';
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    if (screamingBig) {
      ctx.ellipse(9 * s, -86 * s, 6.2 * s, 7.6 * s, 0.15, 0, Math.PI * 2);
    } else {
      ctx.ellipse(8.5 * s, -87 * s, 4.2 * s, 4.8 * s, 0.1, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.stroke();
    // Little pink tongue
    ctx.fillStyle = '#fb7185';
    ctx.beginPath();
    ctx.ellipse(8.5 * s, -83 * s, 3 * s, 2 * s, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  private drawHats(ctx: CanvasRenderingContext2D): void {
    const s = this.scale;
    for (const h of this.hats) {
      const hy = this.groundY - h.yOffset;
      ctx.save();
      ctx.translate(h.x, hy);
      ctx.rotate(h.rot);
      ctx.shadowColor = h.deflected ? '#fef08a' : '#ef4444';
      ctx.shadowBlur = 12;
      ctx.fillStyle = '#09090b';
      ctx.strokeStyle = h.deflected ? '#fde047' : '#ef4444';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 2 * s, 22 * s, 5 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-10 * s, 1 * s);
      ctx.lineTo(-8 * s, -12 * s);
      ctx.lineTo(8 * s, -11 * s);
      ctx.lineTo(10 * s, 1 * s);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#e11d48';
      ctx.fillRect(-9 * s, -4 * s, 18 * s, 3.5 * s);
      ctx.restore();
    }
  }

  private drawParticles(ctx: CanvasRenderingContext2D): void {
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.color;
      if (p.kind === 'glitter') {
        ctx.translate(p.x, p.y);
        ctx.rotate(Math.PI * 0.25);
        ctx.fillRect(-p.size * 0.5, -p.size * 0.5, p.size, p.size);
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawComicPops(ctx: CanvasRenderingContext2D): void {
    for (const c of this.comicPops) {
      const alpha = Math.min(1, (c.life / c.maxLife) * 1.45);
      const popScale = c.scale * this.scale * (c.life > c.maxLife * 0.78 ? 1.18 : 1);
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.rot);
      ctx.scale(popScale, popScale);
      ctx.globalAlpha = alpha;

      ctx.font = '800 17px "Bricolage Grotesque", sans-serif';
      const tw = ctx.measureText(c.text).width;
      const bw = tw + 18;
      const bh = 28;

      // Sharp comic shout sticker backing
      ctx.fillStyle = c.bg;
      ctx.strokeStyle = '#09090b';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(-bw * 0.5, -bh * 0.5, bw, bh, 6);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = c.color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(c.text, 0, 1);

      ctx.restore();
    }
  }

  private drawRain(ctx: CanvasRenderingContext2D): void {
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.28)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (const r of this.rain) {
      ctx.moveTo(r.x, r.y);
      ctx.lineTo(r.x - r.len * 0.32, r.y + r.len);
    }
    ctx.stroke();
  }

  private drawAtmosphereOverlays(ctx: CanvasRenderingContext2D): void {
    // Soft edge cinematic vignette
    const vig = ctx.createRadialGradient(
      this.width * 0.5,
      this.height * 0.48,
      this.height * 0.32,
      this.width * 0.5,
      this.height * 0.5,
      Math.max(this.width, this.height) * 0.75,
    );
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(1, 'rgba(6, 8, 18, 0.42)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, this.width, this.height);

    // Subtle pulsing crimson panic border when pursuer is dangerously close!
    if (this.mode === 'PLAYING' && this.pursuerGap < 34) {
      const pulse = 0.55 + 0.45 * Math.sin(this.worldTime * 10);
      const strength = ((34 - this.pursuerGap) / 34) * 0.34 * pulse;
      const pv = ctx.createRadialGradient(
        this.width * 0.5,
        this.height * 0.5,
        this.height * 0.25,
        this.width * 0.5,
        this.height * 0.5,
        this.width * 0.65,
      );
      pv.addColorStop(0, 'rgba(220, 38, 38, 0)');
      pv.addColorStop(1, `rgba(220, 38, 38, ${strength})`);
      ctx.fillStyle = pv;
      ctx.fillRect(0, 0, this.width, this.height);
    }
  }
}
