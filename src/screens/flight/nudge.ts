/**
 * Every value is set by hand, never typed: each slider gets a "−" and "+" that move it one
 * person-sized step (`data-nudge`, or `data-nudge-rel` × its value), as a drag would.
 */
export function addNudges(root: HTMLElement, signal?: AbortSignal) {
  const wire = () =>
    root.querySelectorAll<HTMLInputElement>('input[type="range"]').forEach((range) => {
      if (range.dataset.nudged || (!range.dataset.nudge && !range.dataset.nudgeRel)) return;
      range.dataset.nudged = '1';
      const make = (sign: number, label: string) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'nudge';
        b.textContent = sign < 0 ? '−' : '+';
        b.setAttribute('aria-label', label);
        b.addEventListener('click', (e) => {
          e.preventDefault();
          const v = Number(range.value),
            rel = Number(range.dataset.nudgeRel),
            step =
              rel > 0
                ? Math.max(Number(range.step) || 0.001, Math.abs(v) * rel)
                : Number(range.dataset.nudge);
          const next = Math.min(Number(range.max), Math.max(Number(range.min), v + sign * step));
          range.value = String(next);
          range.dispatchEvent(new Event('input', { bubbles: true }));
          range.dispatchEvent(new Event('change', { bubbles: true }));
        });
        return b;
      };
      const wrap = document.createElement('span');
      wrap.className = 'nudge-row';
      range.replaceWith(wrap);
      wrap.append(make(-1, '조금 덜'), range, make(1, '조금 더'));
    });
  wire();
  const watch = new MutationObserver(wire);
  watch.observe(root, { childList: true, subtree: true });
  signal?.addEventListener('abort', () => watch.disconnect());
}
