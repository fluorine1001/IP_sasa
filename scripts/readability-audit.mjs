// Usage: npm run dev, then AUDIT_URL=http://127.0.0.1:5173/ node scripts/readability-audit.mjs [desk|phone] [screen,...]
// Readability audit (docs/design-system.md "가독성 하한"): every visible text element on
// each screen — its font size (>= 18px) and WCAG contrast against the nearest opaque
// background (4.5:1, 3:1 for large text) — and the space around it:
//   overlap  two texts drawn over each other
//   tight    text closer than 4px (up/down) or 6px (sides) to the edge of its own box
//   cramped  two boxed controls stacked with less than 8px between them
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
const root = process.cwd();
const { chromium } = createRequire(root + '/package.json')('playwright');
const stages = readdirSync(root + '/data/stages').map((f) =>
  JSON.parse(readFileSync(root + '/data/stages/' + f, 'utf8')),
);
const URL0 =
  (process.env.AUDIT_URL ?? 'http://127.0.0.1:5173/') +
  (process.env.AUDIT_THEME ? '?theme=' + process.env.AUDIT_THEME : '');
const OUT = process.env.AUDIT_OUT ?? 'test-results/readability';
mkdirSync(OUT, { recursive: true });

function audit() {
  const parse = (c) => {
    const m = c.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const [r, g, b, a = 1] = m[1]
      .split(/[ ,/]+/)
      .filter(Boolean)
      .map(Number);
    return { r, g, b, a };
  };
  const lum = ({ r, g, b }) => {
    const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const blend = (top, under) => ({
    r: top.r * top.a + under.r * (1 - top.a),
    g: top.g * top.a + under.g * (1 - top.a),
    b: top.b * top.a + under.b * (1 - top.a),
    a: 1,
  });
  function background(el) {
    const layers = [];
    for (let e = el; e; e = e.parentElement) {
      const cs = getComputedStyle(e);
      const c = parse(cs.backgroundColor);
      if (c && c.a > 0) {
        layers.push(c);
        if (c.a >= 0.99) break;
      }
    }
    let out = { r: 26, g: 31, b: 46, a: 1 }; // page / canvas space colour (--n-900)
    for (const l of layers.reverse()) out = blend(l, out);
    return out;
  }
  // Visually hidden (screen-reader labels): clipped to nothing.
  const clipped = (el) => {
    for (let e = el, k = 0; e && k < 4; e = e.parentElement, k++) {
      const cs = getComputedStyle(e);
      if ((cs.clip && cs.clip !== 'auto') || (cs.clipPath && cs.clipPath !== 'none')) return true;
    }
    return false;
  };
  const seen = new Set();
  const issues = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = n.textContent.trim();
    if (!text) continue;
    const el = n.parentElement;
    if (!el || seen.has(el)) continue;
    seen.add(el);
    const r = el.getBoundingClientRect();
    if (
      r.width < 1 ||
      r.height < 1 ||
      r.bottom < 0 ||
      r.right < 0 ||
      r.top > innerHeight ||
      r.left > innerWidth
    )
      continue;
    const cs = getComputedStyle(el);
    if (
      cs.visibility === 'hidden' ||
      +cs.opacity === 0 ||
      clipped(el) ||
      el.closest('.sr-only,[aria-hidden="true"],[hidden],dialog:not([open])')
    )
      continue;
    let opacity = 1;
    for (let e = el; e; e = e.parentElement) opacity *= +getComputedStyle(e).opacity;
    const size = parseFloat(cs.fontSize);
    const bold = +cs.fontWeight >= 700;
    const bg = background(el);
    const fg0 = parse(cs.color) ?? { r: 240, g: 240, b: 240, a: 1 };
    const fg = blend({ ...fg0, a: fg0.a * opacity }, bg);
    const L1 = lum(fg),
      L2 = lum(bg);
    const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const disabled = !!el.closest(':disabled,[aria-disabled="true"]');
    // Stricter than WCAG AA: words must stand clear of what they sit on (7:1, 4.5:1 large).
    const large = size >= 24 || (size >= 18.66 && bold);
    const need = large ? 4.5 : 7;
    const path = [el, el.parentElement]
      .filter(Boolean)
      .map(
        (e) =>
          e.tagName.toLowerCase() +
          (e.id ? '#' + e.id : '') +
          (e.classList.length ? '.' + [...e.classList].slice(0, 2).join('.') : ''),
      )
      .reverse()
      .join(' > ');
    if (size < 17.9 || (!disabled && ratio < need))
      issues.push({
        path,
        text: text.slice(0, 40),
        size: +size.toFixed(1),
        ratio: +ratio.toFixed(2),
        need,
      });
  }
  // Space: texts drawn over each other, text pressed against its box, boxes stacked too close.
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.bottom < 0 || r.top > innerHeight) return null;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || +cs.opacity === 0) return null;
    if (el.closest('.sr-only,[aria-hidden="true"],[hidden],dialog:not([open])') || clipped(el))
      return null;
    let o = 1;
    for (let e = el; e; e = e.parentElement) o *= +getComputedStyle(e).opacity;
    if (o < 0.05) return null;
    // Covered by something on top (a dialog over the page): not what the player reads.
    const cx = Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)),
      cy = Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2));
    const top = document.elementFromPoint(cx, cy);
    if (top && top !== el && !el.contains(top) && !top.contains(el)) return null;
    return r;
  };
  const name = (e) =>
    e.tagName.toLowerCase() +
    (e.id ? '#' + e.id : '') +
    (e.classList.length ? '.' + [...e.classList].slice(0, 2).join('.') : '');
  const texts = [];
  for (const el of seen) {
    const r = visible(el);
    if (!r) continue;
    const range = document.createRange();
    range.selectNodeContents(el);
    const tr = range.getBoundingClientRect();
    if (tr.width < 1) continue;
    texts.push({ el, r: tr });
  }
  for (let i = 0; i < texts.length; i++)
    for (let j = i + 1; j < texts.length; j++) {
      const a = texts[i],
        b = texts[j];
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left),
        h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (w > 2 && h > 2)
        issues.push({
          kind: 'overlap',
          path: name(a.el) + ' × ' + name(b.el),
          text: a.el.textContent.trim().slice(0, 20) + ' / ' + b.el.textContent.trim().slice(0, 20),
        });
    }
  const boxed = (el) => {
    const cs = getComputedStyle(el);
    const bg = parse(cs.backgroundColor);
    return (
      (bg && bg.a > 0.05) || parseFloat(cs.borderTopWidth) > 0 || parseFloat(cs.borderLeftWidth) > 0
    );
  };
  for (const { el, r: tr } of texts) {
    // The text's own box: the element itself, or the nearest boxed ancestor within 2 levels.
    let box = null;
    for (let e = el, k = 0; e && k < 3; e = e.parentElement, k++)
      if (boxed(e)) {
        box = e;
        break;
      }
    if (!box || box === document.body) continue;
    const b = box.getBoundingClientRect();
    if (b.height > 120 || b.width > 600) continue;
    const top = tr.top - b.top,
      bottom = b.bottom - tr.bottom,
      left = tr.left - b.left,
      right = b.right - tr.right;
    if (Math.min(top, bottom) < 3 || Math.min(left, right) < 5)
      issues.push({
        kind: 'tight',
        path: name(box),
        text: el.textContent.trim().slice(0, 30),
        gap: [top, right, bottom, left].map((x) => Math.round(x)),
      });
  }
  // The fixed design (riveted console) must be the one in force on every screen.
  if (
    document.body.classList.contains('game-ui') &&
    getComputedStyle(document.body).getPropertyValue('--k-surface').trim().toLowerCase() !==
      '#474e57'
  )
    issues.push({ kind: 'theme', path: 'body', text: 'riveted console tokens not in force' });
  // Words cut off: a box shorter or narrower than its own text (overflow hidden), and labels
  // drawn by CSS (::before/::after) whose line box is shorter than the type.
  for (const el of document.querySelectorAll('body *')) {
    const r = el.getBoundingClientRect();
    // Visually hidden text (1px clip boxes for screen readers) is not on screen.
    if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.top > innerHeight) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || el.closest('[hidden],dialog:not([open]),.sr-only')) continue;
    const hides = /hidden|clip/.test(cs.overflow + cs.overflowX + cs.overflowY);
    if (
      hides &&
      el.textContent.trim() &&
      el.children.length === 0 &&
      (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) &&
      !/ellipsis/.test(cs.textOverflow) &&
      !(el instanceof HTMLInputElement)
    )
      issues.push({ kind: 'cut', path: name(el), text: el.textContent.trim().slice(0, 30) });
    for (const pseudo of ['::before', '::after']) {
      const ps = getComputedStyle(el, pseudo);
      if (!ps.content || ps.content === 'none' || ps.content === 'normal' || ps.content === '""')
        continue;
      if (ps.display === 'none') continue;
      const size = parseFloat(ps.fontSize),
        lh = parseFloat(ps.lineHeight);
      if (!/[\p{L}\p{N}]/u.test(ps.content.replace(/attr\(.*?\)/, 'x'))) continue;
      if (size < 17.9 || (Number.isFinite(lh) && lh < size * 1.15))
        issues.push({
          kind: 'cut',
          path: name(el) + pseudo,
          text: ps.content.slice(0, 30),
          size,
          lineHeight: lh,
        });
    }
  }
  const boxes = [
    ...document.querySelectorAll(
      'button, input, select, meter, progress, .meter, [class*="meter"], label.dv-field, .stage-card, section, details',
    ),
  ]
    .map((el) => ({ el, r: visible(el) }))
    .filter((x) => x.r && x.r.height >= 8 && boxed(x.el));
  for (let i = 0; i < boxes.length; i++)
    for (let j = 0; j < boxes.length; j++) {
      const a = boxes[i],
        b = boxes[j];
      if (i === j || a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const overlapX = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      const gap = b.r.top - a.r.bottom;
      if (
        overlapX > 12 &&
        gap >= -0.5 &&
        gap < 7.5 &&
        a.el.parentElement?.getAttribute('role') !== 'group'
      )
        issues.push({
          kind: 'cramped',
          path: name(a.el) + ' ↕ ' + name(b.el),
          text: a.el.textContent.trim().slice(0, 16) + ' / ' + b.el.textContent.trim().slice(0, 16),
          gap: Math.round(gap),
        });
    }
  return issues;
}

const screens = [
  ['title', async (p) => {}],
  [
    'campaign',
    async (p) => {
      await p.locator('#start').click();
    },
  ],
  [
    'plan1',
    async (p) => {
      await openStage(p, 1);
    },
  ],
  [
    'brief1',
    async (p) => {
      await openStage(p, 1);
      await p.locator('#goal-details').click();
    },
  ],
  [
    'flight1',
    async (p) => {
      await openStage(p, 1);
      await p.locator('#launch').click();
      await p.waitForTimeout(3000);
    },
  ],
  [
    'result1',
    async (p) => {
      await openStage(p, 1);
      await p.locator('#launch').click();
      await p.waitForTimeout(13000);
    },
  ],
  [
    'plan5',
    async (p) => {
      await openStage(p, 5);
    },
  ],
  [
    'result3',
    async (p) => {
      await openStage(p, 3);
      await p.locator('#launch').click();
      await p.keyboard.press('e');
      await p.locator('#result').waitFor({ state: 'visible', timeout: 120000 });
    },
  ],
  [
    'plan5after',
    async (p) => {
      await openStage(p, 5);
      await p.locator('#launch').click();
      await p.keyboard.press('e');
      await p.locator('#result').waitFor({ state: 'visible', timeout: 120000 });
      await p.getByRole('button', { name: '계획으로', exact: true }).click();
      await p.locator('.timeline-event').first().dispatchEvent('click');
    },
  ],
  [
    'plan6',
    async (p) => {
      await openStage(p, 6);
    },
  ],
  [
    'records',
    async (p) => {
      await openStage(p, 1);
      await p.locator('#launch').click();
      await p.waitForTimeout(13000);
      await p
        .locator('#result-close')
        .click()
        .catch(() => {});
      await p.locator('#notes').click();
    },
  ],
  [
    'pause',
    async (p) => {
      await openStage(p, 1);
      await p.keyboard.press('Escape');
    },
  ],
  [
    'tutorials',
    async (p) => {
      await p.locator('#tutorials').click();
    },
  ],
  [
    'lesson',
    async (p) => {
      await p.locator('#tutorials').click();
      await p.locator('[data-stage], .stage-card').first().click();
    },
  ],
  [
    'help',
    async (p) => {
      await p.locator('#help').click();
    },
  ],
  [
    'settings',
    async (p) => {
      await p.locator('#settings').click();
    },
  ],
];
async function openStage(p, order) {
  await p.locator('#start').click();
  const s = stages.find((x) => x.order === order);
  const card = p.locator(`[data-stage="${s.id}"]`);
  for (const ch of await p.locator('[data-chapter]').all()) {
    if (await card.isVisible()) break;
    await ch.click();
  }
  await card.click();
  await p.waitForTimeout(800);
}
const only = process.argv[3]?.split(',');
const device = process.argv[2] ?? 'desk';
const b = await chromium.launch();
const report = {};
const sizes = {};
for (const [name, go] of screens) {
  if (only && !only.includes(name)) continue;
  const p = await b.newPage({
    viewport: device === 'phone' ? { width: 390, height: 844 } : { width: 1440, height: 900 },
  });
  await p.goto(URL0);
  await p.evaluate((ids) => {
    localStorage.setItem('apollo-first-run-v1', 'true');
    localStorage.setItem('apollo-briefing-auto', 'false');
    if (!location.search.includes('theme=')) localStorage.removeItem('apollo-theme');
  }, []);
  await p.goto(URL0);
  await p.waitForTimeout(500);
  try {
    await go(p);
  } catch (e) {
    report[name] = 'NAV ' + e.message.split('\n')[0];
    await p.close();
    continue;
  }
  await p.waitForTimeout(500);
  report[name] = await p.evaluate(audit);
  // Panel sizes, so a phase change that resizes a panel shows up between screens.
  sizes[name] = await p.evaluate(() =>
    Object.fromEntries(
      ['.flight-deck', '.mission-panel', '.resources']
        .map((q) => [q, document.querySelector(q)?.getBoundingClientRect()])
        .filter(([, r]) => r && r.height > 0)
        .map(([q, r]) => [q, Math.round(r.height)]),
    ),
  );
  await p.screenshot({
    path: `${OUT}/${device}-${process.env.AUDIT_THEME ? process.env.AUDIT_THEME + '-' : ''}${name}.png`,
  });
  await p.close();
}
await b.close();
writeFileSync(
  `${OUT}/${device}${process.env.AUDIT_THEME ? '-' + process.env.AUDIT_THEME : ''}.json`,
  JSON.stringify(report, null, 1),
);
for (const [k, v] of Object.entries(report)) console.log(k, Array.isArray(v) ? v.length : v);
console.log('panel heights', JSON.stringify(sizes));
