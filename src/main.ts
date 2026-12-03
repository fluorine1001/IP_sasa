import { installLayerOrder } from './ui/layer-order';
import './ui/game-style';
import { inertialScroll } from './app/inertial-scroll';
import { installScrollCues } from './ui/scroll-cues';
import {
  readSaved,
  writeSaved,
  type App,
  type Screen,
  type ScreenName,
  type PlayArgs,
  type Settings,
} from './app/core.ts';
import { titleScreen } from './screens/title.ts';
import { helpScreen } from './screens/tutorial/screen.ts';
import { settingsScreen } from './screens/settings/screen.ts';
import { stagesScreen } from './screens/stages.ts';
import { tutorialsScreen } from './screens/tutorial/hub.ts';
import { loadMission } from './screens/flight/saves';
import { playScreen } from './screens/flight/screen.ts';
import { tutorialCatalog } from './stages/catalog.ts';
import { liveCatalog } from './stages/live-catalog';
import { installAudio, installUiSounds, setVolumes } from './audio/engine';
import { setRenderOptions } from './render/world';
import { setRepeatSpeed } from './screens/flight/nudge';
// Scopes the illustrated mission-control theme to the game (the workshop keeps its own look).
document.body.classList.add('game-ui');
installLayerOrder(document.querySelector<HTMLElement>('#app')!);
// The game's face (Jua) is a 370 KB file the browser only fetches once text needs it, and
// its @font-face says `swap`: on a cold start (first launch, empty cache) the first screen
// was painted in the system font and then jumped to Jua. index.html keeps #app invisible
// (html.fonts-pending) until the face is loaded, so the first frame anyone sees is in the
// game's own font. A slow or failed load never blocks the game for more than FONT_WAIT_MS.
const FONT_WAIT_MS = 2500;
const fontsReady: Promise<unknown> = document.fonts?.load
  ? Promise.race([
      Promise.all([
        document.fonts.load(`20px 'Jua'`, '아폴로 Aa0'),
        document.fonts.load(`20px 'Pretendard Variable'`, 'Aa0'),
      ]).catch(() => undefined),
      new Promise((resolve) => setTimeout(resolve, FONT_WAIT_MS)),
    ])
  : Promise.resolve();
// Then every other glyph subset loads in the background. A subset fetched on first use swaps
// the font mid-interaction and moves text under the pointer (a chip narrows, a card grows)
// — so none may arrive late.
void fontsReady.then(() => {
  for (const face of document.fonts ?? []) void face.load().catch(() => undefined);
});
const saved = readSaved<Partial<Settings>>('orbit-settings-v1', {});
const unit = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : fallback;
const settings: Settings = {
  volume: unit(saved.volume, 0.7),
  sfxVolume: unit(saved.sfxVolume, 0.8),
  uiVolume: unit(saved.uiVolume, 0.6),
  ambienceVolume: unit(saved.ambienceVolume, 0.5),
  // The one-body calculator is an optional reference, off until the player turns it on.
  orbitTool: saved.orbitTool === true,
  uiScale:
    typeof saved.uiScale === 'number' && Number.isFinite(saved.uiScale)
      ? Math.max(0.85, Math.min(1.25, saved.uiScale))
      : 1,
  // The coordinate grid gives "u" a size on screen; on unless turned off.
  grid: saved.grid !== false,
  trails: saved.trails !== false,
  // Empty stretches of a flight go by fast unless turned off (plan v2, 2026-12-03).
  coastFast: saved.coastFast !== false,
  // Off unless a play test turns it on.
  playtestLog: saved.playtestLog === true,
  reducedMotion: saved.reducedMotion === true,
  muted: saved.muted === true,
  muteUnfocused: saved.muteUnfocused !== false,
  renderScale:
    typeof saved.renderScale === 'number' && Number.isFinite(saved.renderScale)
      ? Math.max(0.5, Math.min(1.5, saved.renderScale))
      : 1,
  // 0 = no limit; otherwise any whole rate from 20 to 240.
  frameLimit:
    typeof saved.frameLimit === 'number' &&
    Number.isFinite(saved.frameLimit) &&
    saved.frameLimit > 0
      ? Math.max(20, Math.min(240, Math.round(saved.frameLimit)))
      : 0,
  effects: saved.effects === 'low' ? 'low' : 'high',
  repeatSpeed:
    typeof saved.repeatSpeed === 'number' && Number.isFinite(saved.repeatSpeed)
      ? Math.max(0.5, Math.min(2, saved.repeatSpeed))
      : 1,
};
const progress = readSaved<unknown>('orbit-completed-v1', []),
  completed = new Set<string>(
    Array.isArray(progress) ? progress.filter((x) => typeof x === 'string') : [],
  );
let screen: Screen | undefined,
  navigation = 0;
const app: App = {
  root: document.querySelector('#app')!,
  settings,
  tutorials: tutorialCatalog,
  completed,
  saveSettings: () => {
    writeSaved('orbit-settings-v1', settings);
    applySettings();
  },
  complete: (id) => {
    completed.add(id);
    writeSaved('orbit-completed-v1', [...completed]);
  },
  go: (name: ScreenName, args?: PlayArgs) => {
    const token = ++navigation;
    screen?.dispose?.();
    screen = undefined;
    if (name === 'editor') {
      if (import.meta.env.DEV)
        void import('./editor/screen').then((m) => {
          if (token === navigation) screen = m.editorScreen(app);
        });
      else app.go('title');
      return;
    }
    screen =
      name === 'title'
        ? titleScreen(app)
        : name === 'help'
          ? helpScreen(app)
          : name === 'settings'
            ? settingsScreen(app)
            : name === 'stages'
              ? stagesScreen(app)
              : name === 'tutorials'
                ? tutorialsScreen(app)
                : args!.tutorial || args!.onReturn
                  ? playScreen(app, args!)
                  : undefined;
    // A mission opens from its save (Ctrl+S in the mission), if it has one.
    if (name === 'play' && !args!.tutorial && !args!.onReturn)
      void loadMission(args!.stage.id).then((save) => {
        if (token !== navigation) return;
        screen = playScreen(
          app,
          args!,
          save ? { plan: save.plan, trials: save.trials, savedAt: save.savedAt } : undefined,
        );
      });
  },
};
let focused = document.hasFocus();
function applySettings() {
  document.body.classList.toggle('reduced-motion', settings.reducedMotion);
  document.documentElement.style.setProperty('--ui-scale', String(settings.uiScale));
  setRenderOptions({ scale: settings.renderScale, effects: settings.effects });
  setRepeatSpeed(settings.repeatSpeed);
  const silent = settings.muted || (settings.muteUnfocused && !focused);
  setVolumes({
    master: silent ? 0 : settings.volume,
    sfx: settings.sfxVolume,
    ui: settings.uiVolume,
    ambience: settings.ambienceVolume,
  });
}
installAudio({
  master: settings.volume,
  sfx: settings.sfxVolume,
  ui: settings.uiVolume,
  ambience: settings.ambienceVolume,
});
installUiSounds(app.root);
for (const [name, on] of [
  ['focus', true],
  ['blur', false],
] as const)
  addEventListener(name, () => {
    focused = on;
    applySettings();
  });
app.saveSettings();
inertialScroll(app.root);
installScrollCues(document.body);
void fontsReady.then(() => {
  app.go(
    import.meta.env.DEV && new URLSearchParams(location.search).has('editor') ? 'editor' : 'title',
  );
  document.documentElement.classList.remove('fonts-pending');
});
let last = performance.now();
function frame(now: number) {
  // A frame cap skips display refreshes until the frame's time has come.
  if (settings.frameLimit > 0 && now - last < 1000 / settings.frameLimit - 1) {
    requestAnimationFrame(frame);
    return;
  }
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  try {
    screen?.frame?.(dt);
  } catch (error) {
    // One bad frame must not freeze the game: report it and keep the loop alive.
    console.error(error);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
