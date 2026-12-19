export type GameMode = 'TITLE_MENU' | 'PLAYING' | 'PAUSED' | 'GAME_OVER';

export interface HudSnapshot {
  mode: GameMode;
  distance: number;
  bestDistance: number;
  score: number;
  bestScore: number;
  combo: number;
  maxCombo: number;
  screamEnergy: number; // 0..100
  screamCost: number;
  pursuerGap: number; // 0 (caught) .. 100 (far behind)
  pursuerGapMeters: number;
  screamsCount: number;
  postersPassed: number;
  hatsDeflected: number;
  speedBoostActive: boolean;
  muted: boolean;
}

export interface RunSummary {
  distance: number;
  bestDistance: number;
  score: number;
  bestScore: number;
  maxCombo: number;
  screamsCount: number;
  postersPassed: number;
  hatsDeflected: number;
  isNewBest: boolean;
}

export const POSTER_ASSETS = {
  fedora: '/src/assets/images/scare_poster_fedora_1797679275134.jpg',
  thriller: '/src/assets/images/scare_poster_thriller_1797679276014.jpg',
  moonwalk: '/src/assets/images/scare_poster_moonwalk_1797679276037.jpg',
  billboard: '/src/assets/images/scare_poster_billboard_1797679275952.jpg',
} as const;

export const STORAGE_KEYS = {
  bestDistance: 'thriller_street_best_distance_v1',
  bestScore: 'thriller_street_best_score_v1',
  muted: 'thriller_street_muted_v1',
} as const;

export function loadBestStats(): { bestDistance: number; bestScore: number; muted: boolean } {
  try {
    return {
      bestDistance: Math.max(0, Number(localStorage.getItem(STORAGE_KEYS.bestDistance)) || 0),
      bestScore: Math.max(0, Number(localStorage.getItem(STORAGE_KEYS.bestScore)) || 0),
      muted: localStorage.getItem(STORAGE_KEYS.muted) === '1',
    };
  } catch {
    return { bestDistance: 0, bestScore: 0, muted: false };
  }
}

export function saveBestStats(bestDistance: number, bestScore: number): void {
  try {
    localStorage.setItem(STORAGE_KEYS.bestDistance, String(Math.floor(bestDistance)));
    localStorage.setItem(STORAGE_KEYS.bestScore, String(Math.floor(bestScore)));
  } catch {
    // Ignore storage errors in restricted iframes.
  }
}

export function saveMuted(muted: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEYS.muted, muted ? '1' : '0');
  } catch {
    // Ignore storage errors.
  }
}
