# Hiring desk redesign: decisions and field handoff

Design study and delivery contract, not a live screen. The [standalone preview](hiring-desk-study.html) uses fictional jobs. Preserve TurfCut's brand and permission model. This is not a restyle of its dashboard cards.

## The problem, verified on the current implementation

- `src/app/hiring/page.tsx` leads with volume totals and a seven-column job table. `src/lib/hiring.ts` defaults to sorting by applications received; it does not answer which job needs action first.
- The Applied and Offered links both lead to the same Applicants view. `src/lib/applicants.ts` has an open filter that includes both, but no exact stage targets. Labels and destinations disagree.
- Applicant review, opt-in Matches, and Invites are distinct flows. Do not merge them into an unlabelled card or expose withheld details to fill design gaps.
- Walkbooks already exist under the job and have field access checks. A recruiter should see a handoff at the right moment if allowed; Hiring access does not grant field read or write.

## Direction

**Hiring desk.** Give the page one job: make the next staffing decision obvious. Put a ranked queue above a compact staffing ledger. Use the strong dark-plum shell, warm work surface, tight sans-serif headlines, tabular counts, thin rules, and one filled green primary action. Reserve status colors for meaning; every color has a word. Use space and line weight before another card. Typography and tone in the study are directional; retain the already-approved app shell, navigation, and dark theme.

- **Needs attention:** group by job, show what changed and what staff can do, and put time-sensitive understaffing or real offer deadlines before mere volume. Use real dates, stage counts, and capacity where available. No recommendation score or extra ranking of people. If tomorrow's job has no recorded capacity, do not call it understaffed. A queue row opens one exact, prefiltered destination.
- **Open jobs:** one scan line for job, start, filled/needed, outstanding decisions, and next action. Condense rather than horizontally scroll on phones. Sort controls stay in one place and keep URL state.
- **Applicants:** use clear text filters for Needs decision, Awaiting response, and All. Add exact Applied/Offered query parameters and test parity with server expiry/retracted rules. Clicking a count should not take a second filter change. Keep the existing inspector/peek pattern and preserve focus, sort, and scroll when returning. Keep “Not shared” distinct from “Not set”.
- **Job builder:** keep six-step work already designed in #126. In later slices, make the order of decisions clear (role and pay, when and where, checks before publishing); surface inline blockers in the step that can fix them. Don't reimplement it just to match a screenshot.
- **Hiring → Field:** after staffing, show authorized staff how many draft/unassigned walkbooks need action and an appropriate link. A read-only staff role can find its permitted record without being shown Cut or Assign. No automation of assignment.
- **Turf:** a dedicated map workspace on phone and desktop: the map gets the area, controls get one deliberate toolbar. Pan and drawing modes are distinct; undo/clear, fit/zoom, close, and a labeled done action are reachable. No tile or brand recolor in this slice. Exiting keeps a draft on its parent form and never publishes or assigns it.

## Sequence and ownership

1. Finish full-screen turf and verify it as its own feature independent of Hiring.
2. Add exact stage deep links and server tests, then build the Hiring index decision queue and compact job ledger on top of current contracts.
3. Unify Applicants/Invites details and hiring-to-field handoff only after the shared Pipeline/Inspector work lands.
4. Add exact polygon cut preview and the no-upload public-address pilot per [draw-to-walkbooks](DRAW_TO_WALKBOOKS.md); keep authorization and data layers separate.

Do not duplicate #126 builder/profile work, #208 future CRM mockups, #230 inspector work, #262 basemap and worker directions, or Claude's `ui/pipeline-table` claim. This draft changes no app, shared table primitives, data access, policies, or schema.

## Acceptance

- One click from the hiring desk to the right job/state; the count and results agree. No fake staffing data. Handle empty, no access, expired offers, long names, multiple jobs and filtered states. Preserve existing permissions and unshared values.
- Check 320, 390, 768 and 1440 px; dark and light; 44 px touch actions on phone; keyboard focus, screen-reader names, and no horizontal overflow. Confirm creation does not drown out the current work.
- On the map, pan creates no point; draw/undo edits the same polygon in both sizes; Escape and Done preserve it and restore focus without submitting; small-viewport controls do not obscure the active drawing area.
- Chromium static study was rendered at 320, 390 and 1280 px with no horizontal overflow. It is not an authenticated, role or interaction test. Verify production slices with local synthetic fixtures before claiming those results.

## Product references

- [Ashby Candidate Pipeline](https://docs.ashbyhq.com/candidate-pipeline): job- and stage-specific queues.
- [ArcGIS Web Editor toolbars](https://doc.arcgis.com/en/web-editor/latest/create-and-edit/toolbars.htm): clearly grouped map controls.
- [SalesRabbit map area selection](https://help.salesrabbit.com/hc/en-us/articles/38811779491607-Area-Assignments-Mobile-App): draw directly in territory context. Use the interaction idea, not its look.
