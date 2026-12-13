// Captures the organization's Pipeline (/hiring) at 430 and 1440, light and dark, and records what was measured.
//   node capture.mjs busy    the owner's organization has open jobs (a table)
//   node capture.mjs empty   the owner's organization has none (the empty state)
// Needs: the app on http://localhost:3020 against a local database only, the local auth fixture
// (../hiring-tablet-2026-11-08/auth-fixture.mjs, port 55521), and an OWNER profile with the fixture's user id on the
// organization for that state. See README.md for the setup. Run from the repository root:
//   PLAYWRIGHT_PATH=<playwright module> node docs/design/hero-board/evidence/pipeline-table-2026-12-10/capture.mjs busy
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createHmac } from 'node:crypto';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
const dir = new URL('./', import.meta.url).pathname;
const state = process.argv[2];
assert.ok(state === 'busy' || state === 'empty', 'usage: capture.mjs busy|empty');
// The manifest pins HEAD, so the code it describes must be committed.
if (execFileSync('git', ['status', '--porcelain', '--', 'src'], { encoding: 'utf8' }).trim()) throw new Error('Commit the changes under src/ first: the manifest records the commit the captures show.');
const sub = '00000000-0000-0000-0000-0000000000aa';
const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const browser = await chromium.launch(); // Playwright's own Chromium; no system browser path.
const results = [];
try {
  for (const width of [430, 1440]) for (const theme of ['dark', 'light']) {
    const exp = Math.floor(Date.now() / 1000) + 36000;
    const h = enc({ alg: 'HS256', typ: 'JWT' }), b = enc({ sub, aud: 'authenticated', role: 'authenticated', exp });
    const token = `${h}.${b}.${createHmac('sha256', 'local-only-auth-fixture').update(`${h}.${b}`).digest('base64url')}`;
    const c = await browser.newContext({ viewport: { width, height: width < 600 ? 932 : 900 }, deviceScaleFactor: 2, hasTouch: width < 600 });
    await c.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + enc({ access_token: token, refresh_token: 'local-only', expires_in: 36000, expires_at: exp, token_type: 'bearer', user: { id: sub } }), domain: 'localhost', path: '/' }]);
    await c.addInitScript((t) => localStorage.setItem('turfcut-theme', t), theme);
    const p = await c.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
    await p.goto('http://localhost:3020/hiring', { waitUntil: 'networkidle' });
    await p.evaluate(() => document.fonts.ready);
    let m;
    if (state === 'empty') {
      const panel = p.locator('.empty-state');
      await panel.waitFor();
      assert.equal(await p.locator('table').count(), 0, 'no table with no jobs');
      assert.equal(await panel.locator('a').getAttribute('href'), '/jobs/new');
      m = await panel.evaluate((e) => ({ height: Math.round(e.getBoundingClientRect().height), title: e.querySelector('.empty-state-title')?.textContent, art: e.querySelector('svg[data-art]')?.dataset.art ?? null, overflow: document.documentElement.scrollWidth - innerWidth }));
      assert.equal(m.title, 'No open jobs'); assert.equal(m.art, 'jobs');
      await panel.screenshot({ path: `${dir}${state}-${width}-${theme}.png` });
    } else {
      const wrap = p.locator('.data-table-wrap');
      await wrap.waitFor();
      m = await wrap.evaluate((w) => {
        const th = [...w.querySelectorAll('thead th')].filter((t) => t.querySelector('.data-table-sort') || getComputedStyle(t).position !== 'absolute');
        const chips = [...w.querySelectorAll('.data-table-sort')].map((e) => Math.round(e.getBoundingClientRect().height));
        const row = w.querySelector('tbody tr'); const rr = row.getBoundingClientRect();
        const cs = getComputedStyle(w);
        return {
          rows: w.querySelectorAll('tbody tr').length, radius: cs.borderTopLeftRadius, overflow: document.documentElement.scrollWidth - innerWidth,
          headerLines: new Set(th.map((t) => Math.round(t.getBoundingClientRect().top))).size, chipHeights: chips, headerCaps: getComputedStyle(w.querySelector('thead th')).textTransform,
          rowHeight: Math.round(rr.height), cardRadius: getComputedStyle(document.querySelector('.stat-tile, .card') ?? w).borderTopLeftRadius,
          zeroCells: w.querySelectorAll('td[data-zero]').length,
        };
      });
      assert.equal(m.radius, '24px'); assert.equal(m.overflow, 0); assert.equal(m.headerLines, 1); assert.equal(m.headerCaps, 'none');
      if (width < 600) {
        assert.ok(m.chipHeights.every((h) => h >= 44), 'every sort chip is at least 44px tall');
        // One tap sorts, a second flips it, and the sorted chip says so.
        const applied = p.getByRole('button', { name: 'Applied' });
        await applied.tap(); assert.equal(await p.locator('th[aria-sort="ascending"]').count(), 1);
        await applied.tap(); assert.equal(await p.locator('th[aria-sort="descending"]').count(), 1);
        await applied.tap(); await applied.tap(); // back to ascending, then descending: leaves the busiest job first
        await wrap.evaluate((w) => w.scrollIntoView());
      }
      await wrap.screenshot({ path: `${dir}${state}-${width}-${theme}.png` });
    }
    assert.equal(m.overflow, 0); assert.deepEqual(errors, []);
    results.push({ state, width, theme, ...m, errors }); await c.close();
  }
} finally {
  await browser.close();
  const file = `${dir}manifest.json`;
  const prior = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { results: [] };
  writeFileSync(file, JSON.stringify({
    commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    before: 'b0ad91fb (master before this change); the before-*.png files were captured there with the same measurements',
    browser: 'Playwright Chromium', route: '/hiring, local OWNER',
    note: 'Local database (the demo seed) and the local auth fixture only. busy = a seeded organization with 6 open jobs; empty = one with none. Screenshots are the table or the empty state only.',
    results: [...prior.results.filter((r) => r.state !== state), ...results],
  }, null, 2) + '\n');
}
