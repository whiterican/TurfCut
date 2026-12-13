# The hiring side overhaul, slices 2 to 5

What changed, on the real routes, on a phone and on desktop (synthetic demo people, local database). The plan and the
audit are in `docs/design/hero-board/reviews/2026-12-10-hiring-overhaul/`; the Pipeline table (slice 1) has its own
folder, `../pipeline-table-2026-12-10/`. "Before" is `../../reviews/2026-12-10-hiring-overhaul/today/` (430px, light,
master at `b0ad91fb`).

| Slice | Screen | Was | Is |
|---|---|---|---|
| 2 | Applicants, Matches, Invites | A heading block, an eyebrow repeating the tab, two pill buttons, then a row of chip tabs | A quiet back link, the job title, one status line, and one segmented control: Job, Applicants, Matches, Invites (counts beside the names). The job page has the same control, so "Job" is not a dead end. Invites' empty state has the drawing and a next step |
| 3 | Applicants (and Matches) on a phone | Six identical label-and-value rows per person; a 16px checkbox; "0 selected" | A card per person: checkbox (a 44px target) and name, the stage as a chip, then the facts two across, label over value. A value not shared is muted italic, never a blank or a zero. The idle bar says what the checkboxes are for |
| 4 | The organization's job page | The worker's hero photo, a paragraph of policy text, "Close this job" as large as the work | No photo for the manager; a back link; a summary band first (waiting, offered, invited, working, filled of spots); "Edit job" with the policy in a disclosure; "Close this job" last |
| 5 | A candidate's page | Two buttons and an eyebrow that repeated the job's name; the whole invite form between the record and its history | The same head; the job is "For <job>" (a link); the invite form behind a disclosure (when it cannot be sent, the reason stays visible) |

## Measured (`manifest.json`, `capture.mjs`)

At 430 (light, dark) and 1280 (light): no page overflow and no page errors on any of the four screens. The script
asserts: exactly one navigation with Job, Applicants, Matches, Invites and one current; its first link is the job
page; no "Job page" pill; every applicant has a stage chip; every checkbox target is at least 44px on a phone; no
hero photo on the manager's job page; five summary figures; "Close this job" after "Walkbooks"; the invite form is a
disclosure, closed by default; the candidate's back link says "Applicants".

## How it was captured

Real routes against a local Postgres built like the acceptance databases (shim, setup SQL, base seed, `seed:demo`), the
local-only auth fixture `../hiring-tablet-2026-11-08/auth-fixture.mjs` on port 55521, and an OWNER profile with the
fixture's user id on a demo organization with a published job and four applicants. No production services.

1. `node docs/design/hero-board/evidence/hiring-tablet-2026-11-08/auth-fixture.mjs`
2. The app on port 3020 with `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:55521` and `DATABASE_URL` / `DIRECT_URL` at the
   local database.
3. From the repository root: `JOB_ID=<job> ENGAGEMENT_ID=<an applicant's engagement> PLAYWRIGHT_PATH=<playwright module> node docs/design/hero-board/evidence/hiring-overhaul-2026-12-10/capture.mjs`.
   It uses Playwright's own Chromium and refuses to run while `src/` has uncommitted changes.

## Also checked by hand, not in the manifest

On a phone, a tap beside the 16px checkbox selects the person (the count and the bulk actions appear); the invite
disclosure opens to the working form; the Matches table's card layout shares the CSS but the demo data has no matches,
so it was not rendered; a "Not shared" divider row measured full width (396 of 396px).

## Not established

A real iPhone or Safari. The organization's job page lost its Share button with the photo (it was on the photo header,
which only workers see now): Caden to say whether managers need one. Slices 6 (the builder) and 7 are not done.
