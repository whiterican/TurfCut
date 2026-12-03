# Inspector link navigation regression

The real `InspectorSelect` component intercepted modified Close clicks and closed the current inspector. Its plain row listener also ran after Next Link had already handled the event, so a row could navigate to its detail route instead of opening the inspector.

The fix moves both click listeners to document capture (with matching cleanup) and makes Close ignore modifiers, non-primary buttons and clicks canceled earlier in capture. Plain inspector navigation runs before Next Link; ordinary close and Escape retain row focus return. No loaders, permissions, data, schema, dependencies or visual styles change.

`before.json` records baseline `26c5f38` with the real component and Next Link: Ctrl-click removes the original selection and creates no extra tab; plain row click navigates to the synthetic detail path with no inspector. That path intentionally has no fixture route; it proves bypass of interception, not a production 404.

`after.json` pins `f31fccc`: four passing cases at 1280/1440 in light/dark. Ctrl-click creates a native tab and Shift-click a native window, with parent selection intact. The harness observes new pages on BrowserContext because this Chromium does not consistently emit an opener popup event for background tabs. Cmd/Alt/non-primary handling is tested with synthetic events canceled by a final observer; this does not claim native macOS or download coverage. An earlier window-capture cancellation remains respected. Escape in a field preserves selection. Plain Close, row selection, and Escape from the heading all return focus correctly. No page runtime errors were recorded.

The fixture runs in the signed-out application shell with no database. It exercises real Next Link, InspectorSelect and router behavior; it does not establish authenticated Applicants data/authorization coverage or real iPhone/Safari behavior. No screenshot is needed for this event-handling-only change.

## Reproduce

Use locked dependencies, run `npx prisma generate`, then copy `fixture.tsx` into **temporary, ignored** `src/app/zz-preview/inspector/page.tsx`. Do not commit that route or deploy a preview fixture. From the repository root start `npm run dev -- --hostname 0.0.0.0 --port 3020` with no production credentials. Run:

```sh
PLAYWRIGHT_PATH=/path/to/playwright node docs/design/hero-board/evidence/inspector-native-close-2026-12-01/check.mjs
```

The external Playwright installation and `/usr/bin/chromium` were used here; `CHROMIUM_PATH` and `BASE_URL` can override those defaults. Stop the dev server and remove the temporary route afterwards. Do not point this harness at production.

Validation at the source fix: typecheck, full ESLint and all **1,380 tests in 148 files** passed. Browser regression: all four cases passed. Local Node was 24.22.3; CI’s configured runtime is the authoritative supported-Node check.
