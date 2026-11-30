/**
 * The most recently opened panel is on top. Whenever a floating panel (briefing, flight
 * notes, a reservation card, menus, results, the pause menu…) goes from closed to open, the
 * block of the page that holds it — its ancestor directly under the app root, such as the
 * flight console for a reservation card — is raised above every other raised block.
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
    if (!block) return;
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
