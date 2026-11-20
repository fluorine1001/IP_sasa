/**
 * The game's one look, in one place: every page that shows game screens (the game and the
 * workshop's test flights) imports this, in this order. The design is fixed — the riveted
 * control-room console (themes.css, chosen 2026-11-20) — and tests/design-lock.test.ts fails
 * if an entry point skips it or another colour scheme appears.
 */
import '@fontsource/jua/korean-400.css';
import '@fontsource/jua/latin-400.css';
import './tokens.css';
import '../style.css';
import '../app/expedition-theme.css';
import '../app/console-theme.css';
import '../app/console-readability.css';
import '../app/console-timeline.css';
import '../app/console-panels.css';
import './components.css';
import './screens.css';
import './figures.css';
import './kit.css';
import './system.css';
import './spacing.css';
import './themes.css';
