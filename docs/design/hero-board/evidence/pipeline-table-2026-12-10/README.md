# The organization's Pipeline table, and the staff data table under it

Caden sent an iPhone screenshot of `/hiring` (the Pipeline) with its table circled: "borders are wrong,
the font and style don't look good, improve it 100 fold". The cause was the shared `DataTable`
(`src/components/staff/DataTable.tsx`, `globals.css`), so the fix is there and the Pipeline gets a layout of its own.

## What was wrong (the `before-*.png` files, master at `b0ad91fb`)

- On a phone the stacked table's header band had square corners and the pane's overflow was visible, so the band
  stuck out past the rounded corners.
- Seven sort buttons wrapped onto two lines, the arrows before the labels, set in tracked capitals (the type scale
  says no tracked capitals).
- The pane's corners were 14px; every other card is 24px.
- With no open jobs, a table header sat over one sentence.
- With jobs, each one was six label-and-value rows, and every zero looked as important as a real count.

## What changed

- **Pane:** the card radius (24px); on a phone it clips to its corners (`overflow: clip`, no scroll box).
- **Header:** the app's label style, sentence case, the sorted column darker.
- **Phone sort:** one strip, "Sort by" and a 44px chip per sortable column; one tap sorts, a second flips it, the
  sorted chip is filled. A table with nothing to sort (the statement) draws no strip.
- **`figures` (the Pipeline):** on a phone each job is its name over a three-across grid of figures, each over its
  name; a linked figure's whole cell is the target. Zeros and values that are not there recede (64% of the text
  colour: 4.9:1 on the lightest card in the light theme, 5.7:1 in the dark). Above the phone the count columns hug
  their figures and the job link is the text colour with a thin rule.
- **Empty:** no table. The shared empty state (drawing, "No open jobs", "Publish a job to start hiring.", and a
  "New job" button for anyone who may edit jobs). The matches page's empty state is a title and a sentence too.
- "A count of nothing" (`data-zero`) and "a value that is not there" (`data-blank`: not shared, or not measured) are
  two flags and never one: a withheld value is not counted as zero.

## Measured (`manifest.json`, `capture.mjs`)

At 430 and 1440, light and dark: pane radius 24px, the header on one line, no page overflow, no page errors. On a
phone every sort chip is 44px tall, and one tap sorts ascending, a second descending (`aria-sort`). The phone
Pipeline's job row is 167px (six label-and-value rows before); the empty state is 258px.
Also checked by hand, not in the manifest: 320 and 360px with "1,204", "112 of 1,000" and a long unbroken title
(nothing overflows); the applicants, matches, jobs and desk pages that share the table.

## How it was captured

Real `/hiring` route against a local Postgres built like the acceptance databases (shim, setup SQL, the base seed
and `seed:demo`, unguarded), the local-only auth fixture `../hiring-tablet-2026-11-08/auth-fixture.mjs` on port
55521, and one OWNER profile with the fixture's user id: on a demo organization with six open jobs for `busy`, on an
organization with none for `empty`. No production services.

1. `node docs/design/hero-board/evidence/hiring-tablet-2026-11-08/auth-fixture.mjs`
2. The app on port 3020 with `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:55521` and `DATABASE_URL` / `DIRECT_URL`
   at the local database.
3. From the repository root: `PLAYWRIGHT_PATH=<playwright module> node docs/design/hero-board/evidence/pipeline-table-2026-12-10/capture.mjs busy`
   (then `empty`, after pointing the profile at the empty organization). It uses Playwright's own Chromium and
   refuses to run while `src/` has uncommitted changes, so the manifest's commit is the code shown.

The `before-*.png` files were captured on master at `b0ad91fb` (before this change) with the same measurements.

## Not established

A real iPhone or Safari (`overflow: clip` with `backdrop-filter`, and `:has()`, need Safari 16 and 15.4; older
versions fall back to the old look). Print, forced colors and the high-contrast "sun" theme were not captured; the
"sun" theme keeps full-strength zeros by rule.
