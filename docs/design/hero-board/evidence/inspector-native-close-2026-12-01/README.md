# Inspector link navigation regression

The real `InspectorSelect` component intercepted modified Close clicks and closed the current inspector. Its plain row listener also ran after Next Link had already handled the event, so a row could navigate to its detail route instead of opening the inspector.

The fix preserves explicit target/download destinations, moves both click listeners to document capture (with matching cleanup) and makes Close ignore modifiers, non-primary buttons and clicks canceled earlier in capture. Plain inspector navigation runs before Next Link; ordinary close and Escape retain row focus return. No loaders, permissions, data, schema, dependencies or visual styles change.

`before.json` records baseline `26c5f38` with the real component and Next Link: Ctrl-click removes the original selection and creates no extra tab; plain row click navigates to the synthetic detail path with no inspector. That path intentionally has no fixture route; it proves bypass of interception, not a production 404.

`after.json` now pins `715fe36`: twelve passing cases. Four at 1280/1440 in light/dark retain inspector behavior; eight at 320/390/768/1024 in both themes verify ordinary detail navigation below the breakpoint. Ctrl-click creates a native tab and Shift-click a native window, with parent selection intact. The harness observes new pages on BrowserContext because this Chromium does not consistently emit an opener popup event for background tabs. Cmd/Alt/non-primary handling is tested with synthetic events canceled by a final observer; this does not claim native macOS or download coverage. An earlier window-capture cancellation remains respected. Escape in a field preserves selection. Plain Close, row selection, and Escape from the heading all return focus correctly. No page runtime errors were recorded.

The fixture runs in the signed-out application shell with no database. It exercises real Next Link, InspectorSelect and router behavior; it does not establish authenticated Applicants data/authorization coverage or real iPhone/Safari behavior. No screenshot is needed for this event-handling-only change.

## Reproduce

Use locked dependencies, run `npx prisma generate`, then copy `fixture.tsx` into **temporary, ignored** `src/app/zz-preview/inspector/page.tsx`. Also copy `fixture-detail.tsx` to temporary `src/app/zz-preview/inspector/[id]/page.tsx` for the narrow-screen fallback check. Do not commit those routes or deploy a preview fixture. From the repository root start `npm run dev -- --hostname 0.0.0.0 --port 3020` with no production credentials. Run:

```sh
PLAYWRIGHT_PATH=/path/to/playwright node docs/design/hero-board/evidence/inspector-native-close-2026-12-01/check.mjs
```

The external Playwright installation and `/usr/bin/chromium` were used here; `CHROMIUM_PATH` and `BASE_URL` can override those defaults. Stop the dev server and remove the temporary route afterwards. Do not point this harness at production.

Validation at the source fix: typecheck, full ESLint and all **1,380 tests in 148 files** passed. That was the original base verification. During the authorized 2026-12-10 window the branch was combined with current master (including #239); Node22.24 typecheck and full lint passed. The new twelve-case browser regression passed. All **1,607 tests in 166 files** passed on the refreshed branch.

## Native attributes, 2026-12-10

The expanded fixture also contains links with explicit `target="_blank"` and `download` attributes. These are not currently set on production table links; they guard against capture-phase interception overriding ordinary HTML semantics. `native-attributes-before.json` records the pending patch before this guard: neither requested new page nor download occurred. The handler now delegates those links to the browser, including Close links. All four wide-screen cases assert native new pages/downloads leave the current selection intact.

The captured `before.json` remains the original production-component baseline at `26c5f38`; the native-attribute probe was against the updated pending PR at `1924237`. They deliberately describe different regressions. The eight narrow cases use a real temporary detail route and Next Link and establish fallback navigation, not production data or authorization coverage. No database or production service is used.

On December 14 the fixture placed example-long before example. At 361fad6 both IDs were marked current and Escape focused the longer ID. The wide cases now check that the longer ID stays unmarked and focus returns to Example row. This tests the generic component with synthetic IDs.
