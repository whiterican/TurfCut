// Captures the hiring screens after slices 2 to 5 of the hiring overhaul (docs/design/hero-board/reviews/2026-12-10-hiring-overhaul)
// at 430 and 1280, light and dark, and records what was measured:
//   applicants  /hiring/<job>/applicants           (slices 2, 3)
//   invites     /hiring/<job>/invites              (slice 2, an empty state)
//   jobpage     /jobs/<job>, as the owning org     (slice 4)
//   person      /hiring/<job>/people/<engagement>  (slice 5)
// Needs: the app on http://localhost:3020 against a local database only, the local auth fixture
// (../hiring-tablet-2026-11-08/auth-fixture.mjs, port 55521), an OWNER profile with the fixture's user id on a demo
// organization that has a published job with applicants, and that job's and an applicant's ids:
//   JOB_ID=<uuid> ENGAGEMENT_ID=<uuid> PLAYWRIGHT_PATH=<playwright module> node docs/design/hero-board/evidence/hiring-overhaul-2026-12-10/capture.mjs
// See README.md. It refuses to run while src/ has uncommitted changes, so the manifest's commit is the code shown.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createHmac } from 'node:crypto';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
const dir = new URL('./', import.meta.url).pathname;
const { JOB_ID, ENGAGEMENT_ID } = process.env;
assert.ok(JOB_ID && ENGAGEMENT_ID, 'set JOB_ID and ENGAGEMENT_ID');
if (execFileSync('git', ['status', '--porcelain', '--', 'src'], { encoding: 'utf8' }).trim()) throw new Error('Commit the changes under src/ first: the manifest records the commit the captures show.');
const sub = '00000000-0000-0000-0000-0000000000aa';
const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const routes = {
  applicants: `/hiring/${JOB_ID}/applicants`,
  invites: `/hiring/${JOB_ID}/invites`,
  jobpage: `/jobs/${JOB_ID}`,
  person: `/hiring/${JOB_ID}/people/${ENGAGEMENT_ID}`,
};
const browser = await chromium.launch(); // Playwright's own Chromium; no system browser path.
const results = [];
try {
  for (const [width, theme] of [[430, 'light'], [430, 'dark'], [1280, 'light']]) {
    const exp = Math.floor(Date.now() / 1000) + 36000;
    const h = enc({ alg: 'HS256', typ: 'JWT' }), b = enc({ sub, aud: 'authenticated', role: 'authenticated', exp });
    const token = `${h}.${b}.${createHmac('sha256', 'local-only-auth-fixture').update(`${h}.${b}`).digest('base64url')}`;
    const c = await browser.newContext({ viewport: { width, height: width < 600 ? 932 : 900 }, deviceScaleFactor: width < 600 ? 2 : 1, hasTouch: width < 600 });
    await c.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + enc({ access_token: token, refresh_token: 'local-only', expires_in: 36000, expires_at: exp, token_type: 'bearer', user: { id: sub } }), domain: 'localhost', path: '/' }]);
    await c.addInitScript((t) => localStorage.setItem('turfcut-theme', t), theme);
    for (const [name, path] of Object.entries(routes)) {
      const p = await c.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
      await p.goto('http://localhost:3020' + path, { waitUntil: 'networkidle' });
      await p.evaluate(() => document.fonts.ready);
      const m = await p.evaluate(({ name, width }) => {
        const q = (s) => document.querySelectorAll(s).length;
        const out = { overflow: document.documentElement.scrollWidth - innerWidth, photo: q('.job-photo-head') };
        if (name === 'applicants' || name === 'invites') {
          const links = [...document.querySelectorAll('nav[aria-label="This job"] a')];
          out.navLinks = links.map((a) => a.textContent.trim());
          out.navCurrent = links.filter((a) => a.getAttribute('aria-current') === 'page').length;
          out.navFirstHref = links[0]?.getAttribute('href');
          out.backLink = document.querySelector('.page-header .btn-ghost')?.textContent.trim();
          out.oldJobPagePill = [...document.querySelectorAll('.page-header a.btn-secondary')].filter((a) => a.textContent.trim() === 'Job page').length;
        }
        if (name === 'applicants') {
          const rows = [...document.querySelectorAll('.data-table-people tbody tr')];
          out.rows = rows.length; out.rowsWithChip = rows.filter((r) => r.querySelector('td[data-badge]')).length;
          out.hit = [...document.querySelectorAll('.data-table-select-hit')].map((l) => Math.round(l.getBoundingClientRect().height));
        }
        if (name === 'jobpage') {
          out.summaryFigures = q('.summary-band > div');
          const heads = [...document.querySelectorAll('h2.section-title')].map((e) => e.textContent.trim());
          out.sectionOrder = heads;
          out.closeLast = heads.lastIndexOf('Close this job') > heads.indexOf('Walkbooks') && heads.indexOf('Walkbooks') > -1;
          out.navCurrent = [...document.querySelectorAll('nav[aria-label="This job"] a[aria-current="page"]')].map((a) => a.textContent.trim());
        }
        if (name === 'person') {
          const d = [...document.querySelectorAll('details')].find((x) => x.textContent.includes('Invite to a job'));
          out.inviteIsDisclosure = !!d; out.inviteOpenByDefault = !!d?.open;
          out.backLink = document.querySelector('.page-header .btn-ghost')?.textContent.trim();
          out.eyebrowLink = document.querySelector('.masthead-context a')?.getAttribute('href');
        }
        return out;
      }, { name, width });
      assert.equal(m.overflow, 0, `${name} overflows at ${width}`);
      assert.deepEqual(errors, []);
      if (name === 'applicants' || name === 'invites') {
        assert.deepEqual(m.navLinks.map((t) => t.replace(/\s*\d+$/, '')), ['Job', 'Applicants', 'Matches', 'Invites']);
        assert.equal(m.navCurrent, 1); assert.equal(m.navFirstHref, `/jobs/${JOB_ID}`); assert.equal(m.backLink, 'Pipeline'); assert.equal(m.oldJobPagePill, 0);
      }
      if (name === 'applicants') {
        assert.ok(m.rows > 0 && m.rowsWithChip === m.rows, 'every person has a stage chip');
        if (width < 600) assert.ok(m.hit.every((h) => h >= 44), 'the checkbox target is 44px on a phone');
      }
      if (name === 'jobpage') { assert.equal(m.photo, 0, 'no hero photo on the manager page'); assert.ok(m.summaryFigures >= 4); assert.ok(m.closeLast, 'Close this job comes after Walkbooks'); assert.deepEqual(m.navCurrent, ['Job']); }
      if (name === 'person') { assert.ok(m.inviteIsDisclosure && !m.inviteOpenByDefault); assert.equal(m.backLink, 'Applicants'); assert.equal(m.eyebrowLink, `/jobs/${JOB_ID}`); }
      await p.screenshot({ path: `${dir}${name}-${width}-${theme}.png` }); // the first screen, as a person sees it
      results.push({ route: name, width, theme, ...m, errors }); await p.close();
    }
    await c.close();
  }
} finally {
  await browser.close();
  writeFileSync(`${dir}manifest.json`, JSON.stringify({
    commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    before: 'the full-page captures in ../../reviews/2026-12-10-hiring-overhaul/today/ (430, light), master at b0ad91fb',
    browser: 'Playwright Chromium', route: 'hiring pages, local OWNER',
    note: 'Local database (the demo seed) and the local auth fixture only. Synthetic people ("(demo)"). Each screenshot is the first screen, as a person sees it.',
    results,
  }, null, 2) + '\n');
}
