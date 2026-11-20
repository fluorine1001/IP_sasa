/**
 * A panel that scrolls must look like it scrolls. Every scrolling box in the game gets a
 * visible scrollbar (CSS) and, while there is more below or above, a fade and an arrow at
 * that edge (data-more-below / data-more-above), so a cut-off panel never reads as broken.
 */
const SCROLLERS = [
  '#command-popover',
  '#notebook',
  '#result',
  '.mission-panel',
  '.resources',
  'dialog[open]',
  '.menu-sheet',
  '.settings-page',
  '#training-panel .training-scroll',
  '.chapter-missions',
].join(',');

function mark(el: HTMLElement) {
  const cs = getComputedStyle(el);
  const scrolls = /(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 2;
  const below = scrolls && el.scrollTop + el.clientHeight < el.scrollHeight - 2;
  const above = scrolls && el.scrollTop > 2;
  if (el.hasAttribute('data-more-below') !== below) el.toggleAttribute('data-more-below', below);
  if (el.hasAttribute('data-more-above') !== above) el.toggleAttribute('data-more-above', above);
}

export function installScrollCues(root: HTMLElement) {
  let queued = false;
  const sweep = () => {
    queued = false;
    root.querySelectorAll<HTMLElement>(SCROLLERS).forEach(mark);
  };
  const soon = () => {
    if (!queued) {
      queued = true;
      requestAnimationFrame(sweep);
    }
  };
  document.addEventListener('scroll', soon, { capture: true, passive: true });
  addEventListener('resize', soon);
  new MutationObserver(soon).observe(root, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['hidden', 'open'],
  });
  setInterval(soon, 600);
}
