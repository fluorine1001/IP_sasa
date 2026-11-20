/** Hold-to-repeat speed (settings · 조작): 1 = default, 2 = twice as fast. */
let repeatSpeed = 1;
export function setRepeatSpeed(speed: number) {
  repeatSpeed = Math.max(0.5, Math.min(2, speed));
}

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
        const step1 = () => {
          const v = Number(range.value),
            rel = Number(range.dataset.nudgeRel),
            step =
              rel > 0
                ? Math.max(Number(range.step) || 0.001, Math.abs(v) * rel)
                : Number(range.dataset.nudge);
          const next = Math.min(Number(range.max), Math.max(Number(range.min), v + sign * step));
          // Keep the value on the step grid (no 0.30000000004).
          range.value = String(Math.round(next * 1e6) / 1e6);
          range.dispatchEvent(new Event('input', { bubbles: true }));
        };
        // Click: one step. Hold: keeps stepping, faster after a moment (fine steps add up).
        let timer: number | undefined,
          held = false;
        const stop = () => {
          if (timer !== undefined) window.clearTimeout(timer);
          timer = undefined;
          if (held) range.dispatchEvent(new Event('change', { bubbles: true }));
        };
        b.addEventListener('pointerdown', (e) => {
          if (e.button !== 0) return;
          held = false;
          let delay = 380,
            count = 0;
          const repeat = () => {
            held = true;
            step1();
            count++;
            delay = (count > 12 ? 30 : 70) / repeatSpeed;
            timer = window.setTimeout(repeat, delay);
          };
          timer = window.setTimeout(repeat, delay);
        });
        b.addEventListener('pointerup', stop);
        b.addEventListener('pointerleave', stop);
        b.addEventListener('pointercancel', stop);
        b.addEventListener('click', (e) => {
          e.preventDefault();
          if (held) {
            held = false;
            return;
          }
          step1();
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
