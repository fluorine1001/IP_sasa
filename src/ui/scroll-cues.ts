/**
 * A panel that scrolls must look like it scrolls (user, 2026-11-20 and 11-23).
 *
 * Native scrollbars are unreliable here: Windows overlay bars, macOS hide-when-idle, and the
 * riveted panels already use ::before/::after, so neither a styled native bar nor a pseudo
 * element fade can be trusted to show. Instead every box that can scroll vertically gets
 * its own rail drawn by the game: an amber thumb on a dark track along its right edge
 * (drag it, or click the track to page), and a soft shade over the edge that has more
 * (no arrow badge: the user found the ▼ tab ugly, 2026-11-23).
 * Any element qualifies by its computed style, so a new scrolling panel needs no list.
 */
type Rail = {
  rail: HTMLDivElement;
  thumb: HTMLDivElement;
  down: HTMLDivElement;
  up: HTMLDivElement;
};

const MIN_THUMB = 32;

function scrolls(el: HTMLElement) {
  if (el.clientHeight < 60) return false;
  if (el.scrollHeight <= el.clientHeight + 2) return false;
  const oy = getComputedStyle(el).overflowY;
  return oy === 'auto' || oy === 'scroll';
}

function visible(el: HTMLElement) {
  if (!el.isConnected || el.closest('[hidden]')) return false;
  if (getComputedStyle(el).visibility === 'hidden') return false;
  const r = el.getBoundingClientRect();
  return r.width > 40 && r.height > 40 && r.bottom > 0 && r.top < innerHeight;
}

/**
 * Where a box's rail and shades live, so they share its layer: a panel opened over it
 * covers them too (user, 2026-12-01: the instruments' rail and shade showed through the
 * flight log). Inside a dialog (the top layer) they go in the dialog. Otherwise they go
 * right after the box's outermost layered ancestor — the block whose z-index places it
 * among the other panels — and take that z-index, so they paint just above their own
 * panel and below anything raised over it.
 */
function layerOf(el: HTMLElement): { after?: HTMLElement; host: HTMLElement; z: string } {
  const dialog = el.closest('dialog');
  if (dialog) return { host: dialog, z: '' };
  let block: HTMLElement | undefined;
  for (let e: HTMLElement | null = el; e && e !== document.body; e = e.parentElement) {
    const cs = getComputedStyle(e);
    if (cs.position !== 'static' && cs.zIndex !== 'auto') block = e;
  }
  if (!block?.parentElement) return { host: document.body, z: '' };
  return { after: block, host: block.parentElement, z: getComputedStyle(block).zIndex };
}

function mount(el: HTMLElement, r: Rail) {
  const { after, host, z } = layerOf(el);
  // Shades first, then the rail: at one z-index, later paints on top.
  const parts = [r.down, r.up, r.rail];
  if (after) {
    if (r.down.previousElementSibling !== after) after.after(...parts);
  } else if (r.rail.parentElement !== host) host.append(...parts);
  for (const p of parts) p.style.zIndex = z;
}

function makeRail(el: HTMLElement): Rail {
  const rail = document.createElement('div');
  rail.className = 'scroll-rail';
  rail.setAttribute('aria-hidden', 'true');
  const thumb = document.createElement('div');
  thumb.className = 'scroll-thumb';
  rail.append(thumb);
  const down = document.createElement('div');
  down.className = 'scroll-more down';
  const up = document.createElement('div');
  up.className = 'scroll-more up';
  // Drag the thumb: the content follows in proportion.
  thumb.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    thumb.setPointerCapture(e.pointerId);
    const startY = e.clientY,
      startTop = el.scrollTop;
    const track = rail.clientHeight - thumb.offsetHeight;
    const span = el.scrollHeight - el.clientHeight;
    const move = (m: PointerEvent) => {
      el.scrollTop = startTop + ((m.clientY - startY) / Math.max(1, track)) * span;
    };
    const stop = () => {
      thumb.removeEventListener('pointermove', move);
      thumb.removeEventListener('pointerup', stop);
      thumb.removeEventListener('pointercancel', stop);
    };
    thumb.addEventListener('pointermove', move);
    thumb.addEventListener('pointerup', stop);
    thumb.addEventListener('pointercancel', stop);
  });
  // Click the track (or a tab): one page that way.
  rail.addEventListener('pointerdown', (e) => {
    if (e.target !== rail) return;
    e.preventDefault();
    const below = e.clientY > thumb.getBoundingClientRect().top;
    el.scrollBy({ top: (below ? 1 : -1) * el.clientHeight * 0.85, behavior: 'smooth' });
  });
  return { rail, thumb, down, up };
}

/** Room above and below the rail on a riveted plate: past the corner rivets (centre 11px
 * in, 5.5px round) with a little air. */
const RIVET_CLEAR = 20;
const rivets = new WeakMap<HTMLElement, boolean>();
/** Does this box (or the plate it fills edge to edge) draw corner rivets? */
function riveted(el: HTMLElement) {
  let known = rivets.get(el);
  if (known === undefined) {
    const has = (e: Element | null) =>
      !!e && /radial-gradient/.test(getComputedStyle(e).backgroundImage);
    const parent = el.parentElement;
    const flush = (a: DOMRect, b: DOMRect) =>
      Math.abs(a.right - b.right) < 8 && Math.abs(a.top - b.top) < 8;
    known =
      has(el) ||
      (!!parent &&
        has(parent) &&
        flush(el.getBoundingClientRect(), parent.getBoundingClientRect()));
    rivets.set(el, known);
  }
  return known;
}

function place(el: HTMLElement, r: Rail) {
  const box = el.getBoundingClientRect();
  // A riveted plate has a rivet in each corner, right where the rail runs: keep the rail
  // between them (user, 2026-12-03). Plain boxes keep the small margin.
  const inset = riveted(el) ? RIVET_CLEAR : 6,
    top = box.top + inset,
    height = Math.max(0, box.height - inset * 2);
  Object.assign(r.rail.style, {
    left: box.right - 14 + 'px',
    top: top + 'px',
    height: height + 'px',
  });
  const span = el.scrollHeight - el.clientHeight;
  const th = Math.max(MIN_THUMB, (height * el.clientHeight) / el.scrollHeight);
  const at = span > 0 ? ((height - th) * el.scrollTop) / span : 0;
  r.thumb.style.height = th + 'px';
  r.thumb.style.transform = `translateY(${at}px)`;
  const below = el.scrollTop + el.clientHeight < el.scrollHeight - 2,
    above = el.scrollTop > 2;
  // The shades cover the inside width of the box at its top and bottom edges.
  const shade = Math.min(44, box.height / 4);
  const across = { left: box.left + 3 + 'px', width: Math.max(0, box.width - 6) + 'px' };
  Object.assign(r.down.style, across, { top: box.bottom - 3 - shade + 'px', height: shade + 'px' });
  Object.assign(r.up.style, across, { top: box.top + 3 + 'px', height: shade + 'px' });
  r.down.hidden = !below;
  r.up.hidden = !above;
  el.toggleAttribute('data-more-below', below);
  el.toggleAttribute('data-more-above', above);
  el.setAttribute('data-scrolls', '');
}

function drop(el: HTMLElement, r: Rail) {
  r.rail.remove();
  r.down.remove();
  r.up.remove();
  el.removeAttribute('data-scrolls');
  el.setAttribute('data-scroll-room', '');
  el.removeAttribute('data-more-below');
  el.removeAttribute('data-more-above');
}

export function installScrollCues(root: HTMLElement) {
  const rails = new Map<HTMLElement, Rail>();
  let queued = false;
  const sweep = () => {
    queued = false;
    const seen = new Set<HTMLElement>();
    root.querySelectorAll<HTMLElement>('*').forEach((el) => {
      if (el.classList.contains('scroll-rail') || el instanceof HTMLCanvasElement) return;
      if (!scrolls(el) || !visible(el)) return;
      seen.add(el);
      let r = rails.get(el);
      if (!r) rails.set(el, (r = makeRail(el)));
      // Follow the box's layer: it may have opened in a dialog, been raised, or the
      // screen may have been redrawn around it.
      mount(el, r);
      place(el, r);
    });
    for (const [el, r] of rails)
      if (!seen.has(el)) {
        drop(el, r);
        rails.delete(el);
      }
  };
  const soon = () => {
    if (!queued) {
      queued = true;
      requestAnimationFrame(sweep);
    }
  };
  document.addEventListener('scroll', soon, { capture: true, passive: true });
  addEventListener('resize', soon);
  new MutationObserver((list) => {
    // Our own rails moving must not wake the sweep again.
    if (list.every((m) => (m.target as HTMLElement).closest?.('.scroll-rail, .scroll-more')))
      return;
    soon();
  }).observe(root, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['hidden', 'open', 'class'],
  });
  setInterval(soon, 500);
}
