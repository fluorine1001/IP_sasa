/*
 * Direction dials: set an angle by pointing at it. Each dial is linked to a range input
 * (`data-dial-for` = the input's data-edit key) and only moves that input, so keyboard,
 * "−/+" and the dial all go through one value. The angle is + counter-clockwise from the
 * dial's base: "up" for a direction measured from a frame (진행, 바깥 …), "right" for an
 * orbit position (위치각, 앞선 각도) drawn as the map shows it.
 */
const SIZE = 120,
  C = SIZE / 2,
  R = 44;

export type DialStyle = {
  /** Where 0° points on the dial. */
  base: 'up' | 'right';
  /** The base direction's name, drawn at its end ("진행", "바깥", …). */
  ref?: string;
  /** "arrow": the craft at the centre, the arrow is the direction. "orbit": a body at the
   * centre and the craft's (or target's) mark on the circle. */
  kind?: 'arrow' | 'orbit' | 'phase';
};

const baseRad = (s: DialStyle) => (s.base === 'up' ? Math.PI / 2 : 0);
const at = (s: DialStyle, deg: number, r: number) => {
  const a = baseRad(s) + (deg * Math.PI) / 180;
  return { x: C + Math.cos(a) * r, y: C - Math.sin(a) * r };
};

function marks(s: DialStyle, deg: number) {
  const kind = s.kind ?? 'arrow';
  if (kind === 'arrow') {
    const tip = at(s, deg, R),
      a = baseRad(s) + (deg * Math.PI) / 180;
    const wing = (k: number) =>
      `${(tip.x - Math.cos(a + k) * 11).toFixed(1)} ${(tip.y + Math.sin(a + k) * 11).toFixed(1)}`;
    return `<path class="dial-set" d="M${C} ${C}L${tip.x.toFixed(1)} ${tip.y.toFixed(1)}"/><path class="dial-set head" d="M${wing(0.45)}L${tip.x.toFixed(1)} ${tip.y.toFixed(1)}L${wing(-0.45)}"/><circle class="dial-grip" cx="${tip.x.toFixed(1)}" cy="${tip.y.toFixed(1)}" r="7"/><circle class="dial-craft" cx="${C}" cy="${C}" r="4"/>`;
  }
  const p = at(s, deg, R);
  if (kind === 'orbit')
    return `<circle class="dial-craft-mark" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="7"/>`;
  const zero = at(s, 0, R);
  return `<circle class="dial-craft-mark" cx="${zero.x.toFixed(1)}" cy="${zero.y.toFixed(1)}" r="5"/><circle class="dial-target-mark dial-grip" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="7"/>`;
}

/** A dial for the range input whose data-edit is `key`, showing `deg`. */
export function dial(key: string, deg: number, s: DialStyle, label: string) {
  const kind = s.kind ?? 'arrow';
  const ref = at(s, 0, R + 4),
    refEnd = at(s, 0, R + 16);
  const centre = kind === 'arrow' ? '' : `<circle class="dial-body" cx="${C}" cy="${C}" r="13"/>`;
  return (
    `<div class="dir-dial" data-dial-for="${key}" data-base="${s.base}" data-kind="${kind}" data-ref="${s.ref ?? ''}">` +
    `<svg viewBox="-24 -14 ${SIZE + 48} ${SIZE + 28}" width="168" height="148" role="slider" tabindex="-1" aria-label="${label}" aria-valuemin="-180" aria-valuemax="180" aria-valuenow="${Math.round(deg)}">` +
    `<circle class="dial-ring" cx="${C}" cy="${C}" r="${R}"/>` +
    `<path class="dial-ref" d="M${C} ${C}L${ref.x.toFixed(1)} ${ref.y.toFixed(1)}"/>` +
    (s.ref
      ? `<text class="dial-ref-label" x="${refEnd.x.toFixed(1)}" y="${(refEnd.y + 4).toFixed(1)}" text-anchor="middle">${s.ref}</text>`
      : '') +
    centre +
    `<g class="dial-marks">${marks(s, deg)}</g></svg></div>`
  );
}

/** Wire every dial under `root` to its input: drag (or click) to point, input → redraw. */
export function addDials(root: HTMLElement, signal?: AbortSignal) {
  const inputFor = (d: HTMLElement) =>
    root.querySelector<HTMLInputElement>(`input[type="range"][data-edit="${d.dataset.dialFor}"]`);
  const styleOf = (d: HTMLElement): DialStyle => ({
    base: d.dataset.base === 'right' ? 'right' : 'up',
    ref: d.dataset.ref || undefined,
    kind: (d.dataset.kind as DialStyle['kind']) || 'arrow',
  });
  const redraw = (d: HTMLElement, deg: number) => {
    const g = d.querySelector('.dial-marks');
    if (g) g.innerHTML = marks(styleOf(d), deg);
    d.querySelector('svg')?.setAttribute('aria-valuenow', String(Math.round(deg)));
  };
  let held: HTMLElement | undefined;
  const point = (d: HTMLElement, e: PointerEvent) => {
    const input = inputFor(d);
    const svg = d.querySelector('svg');
    if (!input || !svg || input.disabled) return;
    const r = svg.getBoundingClientRect();
    // The dial centre in screen space (the viewBox pads every side).
    const scale = r.width / (SIZE + 48);
    const cx = r.left + (24 + C) * scale,
      cy = r.top + (14 + C) * scale;
    const dx = e.clientX - cx,
      dy = -(e.clientY - cy);
    if (Math.hypot(dx, dy) < 6 * scale) return;
    let deg = (Math.atan2(dy, dx) * 180) / Math.PI - (styleOf(d).base === 'up' ? 90 : 0);
    deg = ((((deg + 180) % 360) + 360) % 360) - 180;
    // Whole degrees; within 2° of the base snaps to it, so "exactly along" is easy to hit.
    deg = Math.abs(deg) < 2 ? 0 : Math.round(deg);
    const min = Number(input.min || -180),
      max = Number(input.max || 180);
    input.value = String(Math.max(min, Math.min(max, deg)));
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  root.addEventListener(
    'pointerdown',
    (e) => {
      const d = (e.target as Element).closest<HTMLElement>('.dir-dial');
      if (!d || e.button !== 0) return;
      e.preventDefault();
      // Redrawing replaces the mark under the pointer; outside-click checks must not see
      // a detached node and close the card.
      e.stopPropagation();
      held = d;
      d.setPointerCapture?.(e.pointerId);
      point(d, e);
    },
    { signal },
  );
  root.addEventListener(
    'pointermove',
    (e) => {
      if (held) point(held, e);
    },
    { signal },
  );
  const release = () => {
    if (!held) return;
    inputFor(held)?.dispatchEvent(new Event('change', { bubbles: true }));
    held = undefined;
  };
  root.addEventListener('pointerup', release, { signal });
  root.addEventListener('pointercancel', release, { signal });
  root.addEventListener(
    'input',
    (e) => {
      const input = e.target as HTMLInputElement;
      if (input.type !== 'range' || !input.dataset.edit) return;
      for (const d of root.querySelectorAll<HTMLElement>(
        `.dir-dial[data-dial-for="${input.dataset.edit}"]`,
      ))
        redraw(d, Number(input.value));
    },
    { signal },
  );
}
