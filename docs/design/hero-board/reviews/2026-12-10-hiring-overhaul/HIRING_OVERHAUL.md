# The hiring side: audit and overhaul plan (Dec 10, 2026)

Caden: "The hiring side needs a huge visual overhaul. Look at what can be improved otherwise too."
This is the audit of every hiring screen on a phone and on desktop, what to change, and the order. The captures in
`today/` are the real routes at 430px, light, on the local demo seed (synthetic people, "(demo)" names).

**Direction.** Issue #123 stands: match the redesign that has shipped (tokens, Inter and the type scale, the dock,
the workspace and record templates, stacked phone tables, glass cards). This is a refinement of that language, not a
new one. Nothing here needs a schema change or a dependency. Hard rules unchanged (CLAUDE.md): no worker score, every
ranking shows its components and evidence, only fit signals a worker authorized, "not shared" never counted as zero,
and the jurisdiction hard stop.

## What I found, screen by screen

**Pipeline (`/hiring`)** (`today/` has none; see `../../evidence/pipeline-table-2026-12-10/before-*`). Fixed in #267:
the header band stuck out past the card's corners, seven wrapped sort buttons in tracked capitals, a table header over
an empty sentence, six label-and-value rows per job, zeros as loud as real counts.

**Applicants (`applicants-430-light.png`).** The decision screen, and the weakest on a phone.
- Every person is the same six label-and-value rows. Nothing says what matters; "Stage: Applied" repeats on every row.
- The person's name is the only emphasis, and the checkbox beside it is small.
- "0 selected" floats with a large gap and no sign of what selecting does until something is selected.
- Two rows of navigation (the Pipeline and Job page pills, then the Applicants / Matches / Invites tabs) above a
  disclosure, above a counter, before the first person.

**A candidate's page (`person-430-light.png`).** The right order (the person, the action, why they fit, history,
what they share), and the "Not shared" treatment is good. But:
- "Invite to a job", a whole form, sits mid-page above "When they applied", pushing the record down. It is secondary.
- The fit and credentials rows are plain text; the evidence behind each is not shown as evidence (rule 5).
- Offer / mark in review / not selected are small outlined buttons of equal weight; the main next step is not clear.

**The organization's job page (`jobpage-430-light.png`, 3,854px tall).** A worker-facing marketing layout used for
managing the job.
- A stock hero photo and a paragraph of policy text come before any action or count.
- "Close this job" is as large as the work. Shifts, Open shifts and Walkbooks are each a full section with a
  paragraph and one button. The job's facts (dates, place, spots) are at the very bottom.
- No summary of where the hiring stands (waiting, offered, hired, spots left).

**Invites (`invites-430-light.png`).** Correct but bare: a dense paragraph, a plain box with no next step, and the
same two navigation rows.

**The job builder (`jobnew-430-light.png`).** Six steps, saved as you go. But "Your draft saves as you go" appears
twice, the step is named three times (chip, heading, button), fields have no grouping, and there is no way to see how
the job will look to a worker before publishing. The jurisdiction profile, the hard stop in rule 6, is one select
with no explanation of what it means for this job.

**Everywhere.** Empty states are plain boxes (the shared drawing and a next step exist). Page heads vary: an eyebrow,
a title, a meta line and pills, differently on each screen.

## Status (Dec 10)

Done and reviewed: slices 1 to 5 (PR #267; evidence in `../../evidence/pipeline-table-2026-12-10/` and
`../../evidence/hiring-overhaul-2026-12-10/`). Not started: 6 (the builder) and the remaining empty states in 7.

## The overhaul, in order

Each is its own PR with a rule-9 review and before/after evidence for Astra; none is merged without Caden.

1. **Tables (#267).** Done.
2. **One job workspace header and navigation.** One head for the job page and the hiring pages: a back link, the job
   title, one status line, and a single segmented control (Overview, Applicants, Matches, Invites, plus Shifts and
   Walkbooks where they apply) in place of the pills, tab row and disclosures. S, mostly `HiringTabs` and the heads.
3. **People rows on a phone.** One layout for every list of people (applicants, matches, invites, the workers on a
   job): the name and a stage chip, then only the few facts that say something (credentials met or missing, show rate
   with its sample size, availability), each marked "shared" or "not shared", and one obvious action. The selection
   bar appears when something is selected. M.
4. **The organization's job page.** A summary band first (waiting, offered, hired, spots left), the actions where a
   manager expects them, "Close job" demoted, the job's facts near the top, no hero photo on the management view, and
   Shifts, Open shifts and Walkbooks as sections of one workspace. M to L.
5. **The candidate's page.** The decision and its evidence first (credentials against what the job requires, with the
   source of each), the invite form behind a disclosure, one primary action. M.
6. **The builder.** One heading per step, grouped fields, a live preview of the worker's card, and a plain explanation
   beside the jurisdiction choice. L.
7. **Empty states** with the shared drawing and a next step on invites, the jobs list and the applicants filters. S;
   folded into the slices above.

## Open for Caden (none blocks the slices above)

- Should the hero photo go from the organization's job page entirely, or shrink to a thin banner?
- Is the segmented control's set (Overview, Applicants, Matches, Invites, Shifts, Walkbooks) right, or should Shifts
  and Walkbooks stay as sections?
- The organization's job page lost its Share button with the hero photo (it was only on the photo header). Do managers
  need to share a job's link from there?
- Which one fact on a person's row matters most when only one fits (show rate with its sample, credentials, or
  availability)? Whichever it is, it shows its evidence and never becomes a score.
