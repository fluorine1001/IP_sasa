import type { Stage, RoutePlan, Run } from '../world/types.ts';
/** Types the isolated screens (tutorial, settings) may use without reaching into the model. */
export type { Stage, RoutePlan, TutorialStep } from '../world/types.ts';
export type Settings = {
  /** Master volume 0..1. */
  volume: number;
  sfxVolume: number;
  uiVolume: number;
  ambienceVolume: number;
  grid: boolean;
  trails: boolean;
  reducedMotion: boolean;
  /** Orbit calculator overlay (two-body conic of the visible craft). */
  orbitTool: boolean;
  /** Interface scale, 0.85..1.25. */
  uiScale: number;
  /** Silence everything without losing the volume levels. */
  muted: boolean;
  /** Silence while the game window is in the background. */
  muteUnfocused: boolean;
  /** Map rendering resolution as a share of the screen's pixels, 0.5..1.5. */
  renderScale: number;
  /** Frames per second cap; 0 = follow the display. */
  frameLimit: number;
  /** Painted sky and star field ('high') or a plain sky ('low', lighter on weak machines). */
  effects: 'high' | 'low';
  /** Hold-to-repeat speed of the −/+ buttons, 0.5..2. */
  repeatSpeed: number;
  /** Fly empty stretches (engine off, nothing due soon, well off the ground) at 8×. */
  coastFast: boolean;
  /** Keep a play-test log of finished flights on this device (src/app/playtest-log.ts). */
  playtestLog: boolean;
};
export type PlayArgs = {
  stage: Stage;
  plan?: RoutePlan;
  /** Enable interactive teaching only when entering the dedicated training stage. */
  tutorial?: boolean;
  onReturn?: () => void;
  onTelemetry?: (run: Run, stage: Stage) => void;
  onSolved?: (plan: RoutePlan) => void;
  /** Campaign only: opens the following mission from the result card. */
  next?: () => void;
};
export type ScreenName = 'title' | 'help' | 'settings' | 'stages' | 'tutorials' | 'play' | 'editor';
export interface Screen {
  frame?: (dt: number) => void;
  dispose?: () => void;
}
export interface App {
  root: HTMLElement;
  settings: Settings;
  tutorials: Stage[];
  go: (name: ScreenName, args?: PlayArgs) => void;
  saveSettings: () => void;
  complete: (id: string) => void;
  completed: Set<string>;
}
export const escape = (value: unknown) =>
  String(value).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
const escBound = new WeakSet<AbortSignal>();
export function controls(
  root: HTMLElement,
  events: Record<string, () => void>,
  signal: AbortSignal,
) {
  for (const [id, fn] of Object.entries(events))
    root.querySelector(`#${id}`)?.addEventListener('click', fn, { signal });
  // A screen with a back key also goes back on Esc (user, 2026-12-03), unless a dialog is
  // open (Esc closes that first) or a field is being typed in.
  const back = 'back' in events ? events.back : undefined;
  const key = root.querySelector<HTMLElement>('#back');
  if (back && key && !/Esc/.test(key.title))
    key.title = (key.title || key.getAttribute('aria-label') || '돌아가기') + ' (Esc)';
  // A screen that redraws calls this again with the same signal: one Esc listener each.
  if (back && !escBound.has(signal)) escBound.add(signal);
  else return;
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || e.repeat || !root.isConnected) return;
      if (document.querySelector('dialog[open]')) return;
      if ((e.target as HTMLElement)?.matches?.('input,select,textarea')) return;
      const button = root.querySelector<HTMLButtonElement>('#back');
      if (button && (button.disabled || !button.getClientRects().length)) return;
      e.preventDefault();
      back();
    },
    { signal },
  );
}
export function readSaved<T>(key: string, fallback: T): T {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null');
    return value ?? fallback;
  } catch {
    return fallback;
  }
}
export function writeSaved(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Storage can be disabled; the current session remains playable. */
  }
}
/** The painted sky behind menus (the title screen's backdrop), for screens kept apart. */
export { backdrop, prepare } from '../render/world.ts';
