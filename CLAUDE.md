@AGENTS.md

# Turfcut — working agreements

Non-negotiable. Every milestone, every session.

1. **One milestone at a time.** Never start the next milestone until Caden approves the current one.
2. **Small commits.** Commit after each working slice. Never commit secrets (`.env.local`, keys, tokens — check `.gitignore`).
3. **Append-only history.** Never UPDATE or DELETE rows in `work_events`, `validations`, `payouts`, or `audit_events`. Corrections are new events that supersede; the old value stays. Same rule for `political_preferences` (consent versioning) and `profile_metrics` (versioned aggregates).
4. **Never infer politics.** Matching uses only worker-authorized fit signals. No demographic proxies, no social scraping, no hidden ideology scores, no exceptions. When in doubt, leave it out and ask.
5. **Every ranking explains itself.** Show the weighted components and the evidence behind each. There is no universal worker score anywhere in the system — not in the UI, not in the DB, not in a comment.
6. **Jurisdiction hard stop.** A job cannot publish with an unknown, expired, or unapproved jurisdiction rule profile. Block it with a clear error, never a silent default.
7. **Verify before marking done.** Run typecheck and tests before marking any slice done. Fix failures; don't skip them.
8. **Ask before adding a dependency or changing the data model.** The schema is the contract — changes get explicit approval first.
9. **Have Claude review every step.** After each working slice, a separate Claude reviewer (subagent) reviews the diff for bugs, security and improvements. Fix its findings — or say why not — and have the fixes re-checked before moving on.

## Stack (M0)

Next.js 16 (App Router) + TypeScript · Supabase (Auth + Postgres) · Prisma 6 ·
Vitest · Tailwind v4. Stripe Connect lands in M5.

## Notes for future sessions

- `src/proxy.ts` (not `middleware.ts`) — Next.js 16 renamed the convention.
- Supabase/Prisma clients are lazy: the app boots with no env set; DB/auth
  calls throw clear "missing env" errors. Keep it that way.
- Seed: `npm run seed` (needs `DATABASE_URL`). Idempotent.
- Seed auth users don't exist — `/signup` creates them; link a login to a
  seeded worker by updating the worker's `profileId`.
- Demo data: `npm run seed:demo -- --yes` after the base seed. It writes
  through the app's own rules, so a new rule can break it: when it stops,
  fix the script, not the rule.
- An installed iPhone app draws the page under the clock and the home bar
  (`viewport-fit=cover`, status bar `black-translucent`, in
  `src/app/layout.tsx`). Anything pinned to a screen edge must add
  `env(safe-area-inset-*)`. The phone draws the clock in white and the app
  cannot change that. To check without a phone: Chromium's
  `Emulation.setSafeAreaInsetsOverride` (top 59, bottom 34 for an iPhone).
- iPhone only, and Chromium will not show it: the top glass and the profile
  pill, each with its own `backdrop-filter` or mask, were drawn as solid
  boxes during page transitions while they had a `view-transition-name`
  (Caden's recordings, Nov 13). They are unnamed for that reason; don't name
  them again. The dock and the site header are named and blurred too and
  have not shown it, so this is the first thing to check, not a rule.
- An installed iPhone app reads `theme-color` and the page colour once, at
  load; nothing set later changes the phone's own chrome there.
  `StatusStripColor.tsx` still matters: browsers that do follow
  `theme-color` (Safari and Chrome tabs) get the right strip from it.
  Don't delete it.
- Vercel's free plan allows 100 deployments a day across both projects, and
  each push to a PR branch uses two. Batch pushes.
- Maps are MapLibre over OpenFreeMap (`src/lib/map-gl.ts`): free, no key,
  buildings stand up when tilted. The library's background worker file is
  handed over by URL there (`setWorkerUrl`); without it the map stays blank
  under Turbopack. A tall building hides anything drawn before the map's
  own building layer, so outlines go after it (`layerSlots`). Maps where a
  tap draws or places a point open flat.
- The houses on the map are Overture Maps' buildings (`addHouses` in
  `src/lib/map-gl.ts`), read through the `pmtiles` package: OpenStreetMap
  alone is missing most houses in many US suburbs. Overture names each
  monthly release in the file's address and takes old ones down, so the
  newest is looked up when a map opens; `HOUSES_FALLBACK_RELEASE` is used
  when that lookup fails and should be moved forward now and then. If the
  houses can't be fetched the street map's own buildings stay. A map now
  asks three outside hosts for map squares, by where it looks and with no
  app data: `tiles.openfreemap.org`, `tiles.overturemaps.org` and
  `stac.overturemaps.org` (the list of releases).

- The map's colours are ours, not the street map's: `src/lib/map-brand.ts`
  recolours the fetched style (quiet eggplant tints; turf and doors are the
  only strong colours). Caden asked for this on Dec 10 ("no brown houses,
  no yellow and purple"). A design guard test forbids the brand hexes in
  components, so the palette there is derived tints; don't add exceptions.
- A worker's own-location dot (`locate` on `TurfMap`) is drawn on their
  phone only. Never send its coordinates anywhere, and never move the map
  to it unless they tap for it: moving the map asks the map hosts for the
  squares it shows.
- Walkbook cuts can keep only a party's doors (Caden, Dec 15 2026): the
  importer writes the parties of everyone at each door into the row's
  `sourceData` under `__turfcut_parties__`, and the cut reads that key alone
  (`withVoterData("party filter")`). The party is the job's disclosed
  affiliation, Democratic or Republican only, never the form's. A file with
  no party column is refused, never cut as "no one registered".
- Political fit asks faith and identity only as issue stances, never a
  worker's own religion, race, gender or orientation (Caden, Dec 15 2026).
  Ideology scales and issues in the worker's own words are stored inside the
  `issuePositions` JSON under `_scales` and `_custom` (`toColumns`).
