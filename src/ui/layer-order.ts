/**
 * Two tiers. Base panels — the always-there UI (mission panel, instruments, the console and
 * timeline, status, exit) — stay at the bottom; anything opened covers them where they
 * overlap. Opened panels (reservation card, flight notes, results, menus, dialogs…) sit
 * above, the most recently opened on top: when one goes from closed to open, its block
 * (its ancestor directly under the app root) is raised above every other opened block.
 * A base block is never raised.
 * Raised blocks keep their order in a short list and take z-indexes from LAYER_BASE up, so
 * the numbers stay small; the tutorial's spotlight and panel stay above all of them.
 */
const PANELS = [
  '.mission-goals',
  '#notebook',
  '#command-popover',
  '.program-editor',
  '.dock-menu',
  '.rate-options',
  '.result',
  '.overlay',
  '.ui-dialog',
  'dialog',
].join(', ');
export const LAYER_BASE = 40;
const BASE_PANELS =
  '.mission-panel, .resources, .flight-deck, #flight-status, #exit, #world, canvas';

export function installLayerOrder(app: HTMLElement) {
  const open = new WeakMap<Element, boolean>();
  const order: HTMLElement[] = [];
  const shown = (e: HTMLElement) => {
    if (e.hidden || !e.isConnected) return false;
    if (e instanceof HTMLDialogElement && !e.open) return false;
    const style = getComputedStyle(e);
    return style.display !== 'none' && style.visibility !== 'hidden';
  };
  const blockOf = (e: HTMLElement) => {
    let block: HTMLElement = e;
    while (block.parentElement && block.parentElement !== app) block = block.parentElement;
    return block.parentElement === app ? block : undefined;
  };
  function raise(e: HTMLElement) {
    const block = blockOf(e);
    if (!block || block.matches(BASE_PANELS)) return;
    const at = order.indexOf(block);
    if (at >= 0) order.splice(at, 1);
    // Blocks no longer on the page (a screen change) drop out of the list.
    for (let i = order.length - 1; i >= 0; i--) if (!order[i].isConnected) order.splice(i, 1);
    order.push(block);
    order.forEach((b, i) => (b.style.zIndex = String(LAYER_BASE + i)));
  }
  let frame = 0;
  function scan() {
    frame = 0;
    for (const e of app.querySelectorAll<HTMLElement>(PANELS)) {
      const now = shown(e);
      if (now && !open.get(e)) raise(e);
      open.set(e, now);
    }
  }
  new MutationObserver(() => {
    frame ||= requestAnimationFrame(scan);
  }).observe(app, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['hidden', 'open', 'class'],
  });
  scan();
}
