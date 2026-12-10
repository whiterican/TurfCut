# Hiring desk browser evidence

The approved Astra study informed composition: a photo with hiring review next to it on desktop, stacked on phone. The working page uses the unchanged app shell, current gradient background, existing floating glass dock and real theme tokens. All fixture jobs and names are fictional.

- These captures include the review fixes on master base `4140840`. Prisma schema Git blob was `d46c59764605788f384a6c9244114c6138202011` for both. No differences in `prisma/`, root layout, AppNav, or global CSS.
- Actual HiringDesk, OrgRail, and OrgTabBar rendered in the local Next app. This fixture hides the signed-out top header, then uses the existing organization rail and dock. It does not authenticate or make production data requests.
- Chromium passed at 320, 390, and 1440 px in light, dark and Sunlight. The hero stacks / splits as intended; no horizontal overflow. The phone dock remains fixed with its normal blur and sheen in light/dark; desktop has its normal rail.
- Applied, live-offered and invited links have distinct destinations; zero-count queues are not links. The lead explains its priority and displays seats net of live offers. The sortable pipeline and totals remain available under “Compare all open jobs”. The unit suite checks exact count parity for live, expired and missing offer events and history. Browser fixture verifies destination URLs, not the authenticated lists behind them. A direct signed-out visit to Hiring redirected to login. Empty Hiring shows the expected next step.
- The images are local browser output at 390 and 1440, not mockups. Real iOS Safari and a signed-in organization were not tested.

## Replay

1. Copy `fixture.tsx.txt` to the ignored `src/app/zz-preview/hiring-desk/page.tsx` in an isolated checkout. Never commit the preview route.
2. Run Next locally on port 3131 with dummy Supabase and loopback test database values; no database process is needed for the synthetic fixture or signed-out redirect. Install Playwright Core and `@sparticuz/chromium` outside the app; copy `browser.cjs.txt` to a .cjs file adjacent to those modules and invoke it with Node.
3. Remove the ignored fixture after testing. No application dependencies or persistent data change.
