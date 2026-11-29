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
  const r = el.getBoundingClientRect();
  return r.width > 40 && r.height > 40 && r.bottom > 0 && r.top < innerHeight;
}

function makeRail(el: HTMLElement): Rail {
  const host = el.closest('dialog') ?? document.body;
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
  host.append(rail, down, up);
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

function place(el: HTMLElement, r: Rail) {
  const box = el.getBoundingClientRect();
  const inset = 6,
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
      // A rail made before its dialog opened lives in the wrong layer: remake it.
      const host = el.closest('dialog') ?? document.body;
      if (r && r.rail.parentElement !== host) {
        drop(el, r);
        r = undefined;
      }
      if (!r) rails.set(el, (r = makeRail(el)));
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
