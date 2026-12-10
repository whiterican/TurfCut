# TurfCut hiring-side master plan

Round 2 reviewed plan · 10 December 2026 · Entire employer lifecycle

## Round 2 decisions and build order

Reviewed 10 December 2026 against Claude’s [Round 1 critique](https://github.com/whiterican/TurfCut/pull/269#issuecomment-7579005596). The approved implementation scope at the start of each chapter governs its original design targets. Design targets describe the desired mature product. They are not evidence of shipped behavior.

### First integrated draft

1. Trace a legitimate bulk hiring action through the server and UI. Preserve partial progress, return an outcome per submitted ID and keep inaccessible rows opaque. Exercise duplicate submission and a response lost after commit. Propose persistent operation receipts if existing storage cannot guarantee replay. Keep the current master schema.
2. Reconcile the Hiring desk and job navigation from #266 and #267 on a separate integration branch. Restore the accepted visual details. Cover seats reserved by live offers, an in-progress shift and a readable explanation for the priority job.
3. Implement a shared read-only cut selection and a preview-equals-commit regression. Integrate #264 and assess #268 on their actual heads. For unchanged data verify eligible stop identities as well as counts. On concurrent assignment show the revised selection and prevent duplicates.
4. Rehearse dispatch, no-show repair and a dated roster using current permissions. Show which actions are possible while the worker remains hired, what a disconnected device can actually confirm, and which gaps require a later schema decision. Include evidence for steps that fail.
5. Follow with roster supervision, copy-to-draft, closeout and export reconciliation. Address acquisition follows licensing and coverage verification. Deliver the first reviewable integrated draft without waiting for the provider or schema decisions.

### Decisions reserved to Caden

Org-wide authority and the current database schema apply to this draft. Any per-shift delegation, durable acknowledgment or repair history needing new storage, persistent job-template storage, or change to the global landing route requires a separate proposal. Include user impact, costs, migration and fallback. The draft may reuse existing records, show an honest unavailable state, or add tests without claiming an unresolved capability is built.

### Review evidence and inventory

Codex inspected master’s bulkMove and moveEngagements, access.ts, cutWalkbooks, countDoorsInArea and the WalkbookAssignment model. Claude’s broader chapter inventory is recorded in Round 1. Assign explicit coverage to the credentials console, instant claims, consented scorecard, campaign posts and embeds, message reports/moderation, org approval, notifications, worker invitations and admin jurisdiction profiles. Return one route, owning role, acceptance case and actual result for each. Mark paths that still need tracing. Include cold/warm timings and separate unit, database, desktop-browser and physical-phone evidence.

## 01 · The employer’s operating day

**Approved implementation scope.** Use /hiring as the hiring workflow entry. Preserve /desk as the organization overview and preserve existing landing redirects. A global default remains Caden’s decision.

A field director opens TurfCut with three questions. Can tomorrow’s job run? Who will be there? Does every crew member have the right work? Design the first screen around the earliest unresolved decision for the selected organization and shift. After launch the director’s attention moves to exceptions, verification and pay.

Build one continuous rehearsal using a synthetic petition firm with two jobs, two supervisors, eight scheduled workers and one no-show. A second organization has similar job names. Use these records through every stage so a reviewer can follow the same people, doors and decisions into reconciliation.

Before coding, Claude inventories each route, server action, backing record, permission, current test and active PR. Classify each proposed behavior as shipped, open draft, missing, or awaiting a product decision. Record the commit inspected. Give every missing behavior an owner and acceptance case.

Pilot outcome: a director can publish a job, fill it, launch eight routes, repair an absence and reconcile the shift without staff repairing records. Time each task and record the first place a director asks for help. Compare against that firm’s current workflow.

## 02 · What to match in competitor workflows

**Approved implementation scope.** Keep NGP VAN and SalesRabbit as task benchmarks. Measure with identical fixtures before publishing parity claims.

NGP VAN documents manual cutting, cutting by number of turfs or addresses per turf, tracking progress, and location-based distribution. Its guide also acknowledges cuts can require adjustments around major roads. SalesRabbit documents drawing, naming and assigning areas on web and mobile. Use these specific tasks as parity benchmarks.

Keep distinct concepts in the UI: a reusable geographic boundary, a particular shift’s set of eligible doors, and an issued walkbook with an owner and a history. A boundary can be reused without accidentally reissuing yesterday’s completed work.

Benchmark a downtown grid, a rural route and a multi-unit complex with identical source files. Measure time to an acceptable first cut, manual corrections, missed doors, duplicate assignments and time to replace an absent worker. Record product versions and fixture limitations. Obtain a hands-on i360 comparison before making a parity claim about it.

Sources: https://www.ngpvan.com/wp-content/uploads/2024/10/Turf-Cutting-OBP.pdf and https://help.salesrabbit.com/hc/en-us/articles/360003579274-5-Area-Settings-Assignments-Web . These establish advertised workflows. Competitive speed or reliability needs independent measurement.

## 03 · Information architecture and visual design

**Approved implementation scope.** Connect the two job route trees through #267’s navigation. Deep-link to existing pages and restore context. Keep the #266 hiring index, #267 applicant header with Hiring back label, and #266 stage filters. Verify sorting and totals from the former table. Preserve gradients, themes, floating tabs, translucent dock and the photo alongside application review.

Use Hiring as the organization entry, a job workspace for a single operation, and the selected shift for live decisions. Put cross-job applicant queues at organization level. Keep turf, launch and reconciliation scoped to the job or shift. Deep links must restore the correct org, job, shift and filter after back navigation.

Reuse worker-side colors, type, density and map styling. Preserve the translucent mobile dock. On desktop keep the roster or exception list next to the selected record. On phones let one task occupy the screen and restore scroll and selection on return. Reserve full-screen mode for drawing or inspecting a map.

Design empty, loading, partial, failed, permission-denied and archived states alongside the happy path. Buttons should name the consequence, such as ‘Send 7 walkbooks’. Keep disabled controls paired with a reason and an action the current role can take.

Review light and dark modes at 390, 768 and 1440 pixels, large text, keyboard-only navigation and phone landscape. Verify safe-area clearance, focus restoration, contrast and alternatives to color-coded pins. Provide actual running screenshots for the draft.

## 04 · Organizations, teams and authority

**Approved implementation scope.** Retain current org-wide grants and server authorization. Record the authority matrix before changes. Shift-scoped crew-lead access requires a separate owner decision. Exercise credential review, scorecard consent and platform jurisdiction approval.

A firm may staff multiple projects. A campaign manager may hire across one project while a crew lead can dispatch only assigned shifts. The candidate’s own access is separate. Start with the repository’s existing roles and capabilities; document any missing scope before proposing a new role.

Build a matrix for read, invite, publish, hire, import, draw, dispatch, validate, export and approve pay. For each action specify organization, job and shift relationships, whether an audit entry is required, who can see the result and what happens after membership is revoked.

Apply the same authorization in page loaders, mutations, exports and asynchronous jobs. Treat a pasted job URL, a stale browser tab, and a changed role during an open session as ordinary cases. A redacted applicant profile must stay redacted in search results and downloaded files.

Test two managers with identically named jobs under different organizations, a supervisor reassigned midway through a day and an expired invitation. Exact denial behavior should follow the repository’s established conventions. Report any cross-organization access as release-blocking.

## 05 · Job creation and publishing

**Approved implementation scope.** Reuse draft autosave and publish blockers. Verify publish retries and approval revocation. For duplication, prototype a fresh draft copied from a field allowlist. Never carry workers, accepted terms, assignments, funding or prior approvals. Persistent shared templates await a storage decision.

Let a manager start with an existing job or a saved template. Carry forward reusable instructions, location and role requirements. Reconfirm dates, rate, fund availability and jurisdiction. Preserve a draft across navigation and make its most recent successful save visible.

Use job type to determine the fields and checks shown. Petition, candidate canvassing, fundraising and private sales should share a shell while retaining distinct scripts, credentials and outcome definitions. Phone work belongs in its own assignment surface when enabled. Identify disabled types honestly.

The publish review lists blockers grouped by who can resolve them. Link each item to its field and return to review afterward. Distinguish a missing manager entry from a pending organizational approval. Record the effective terms so an accepted offer remains intelligible after edits.

Test draft resume, duplicate template, pause and reopen, an approval expiring between review and publish, and two organizers editing one draft. A failed publish preserves entered values. A retry cannot create a duplicate job or two public listings.

## 06 · Candidate sourcing and pipeline

**Approved implementation scope.** Implement structured per-selection results for bulk review, offer and decline. Preserve independent per-row eligibility checks and legitimate partial successes. Retry only eligible failed records. Do not disclose whether an inaccessible ID exists. Durable replay semantics require enforceable persistence; document any gap. Defer saved filters and bulk invitations until core actions pass.

Make the next recruiting action visible per job: new applications, invitations awaiting reply, offers expiring, confirmed workers and open seats. Each count opens its exact filtered list and states which date or shift it covers. Distinguish unique applicants from applications spanning several jobs.

Candidate detail should combine consented profile information, applicable credentials, availability, application history for this scope and a communication action. Preserve selection when opening and closing a detail view. Provide explicit handling for missing information or withdrawn access.

Bulk actions show selected count, eligibility, exclusions and the action’s effect before submission. Recheck eligibility on the server. Return a named result per attempted record with a retry for recoverable failures. Paginated selection must state whether it covers a page or all matching records.

Fixture: 12 selected candidates; two have withdrawn, one is already hired, and one no longer satisfies a credential. Submit the remaining eligible actions exactly once. Two recruiters acting on the same candidate should see one transition and a useful explanation of the latest state.

## 07 · Offers, capacity and worker agreements

**Approved implementation scope.** Keep current capacity semantics: a live offer reserves a seat and an invitation does not. Verify expiration at the exact boundary, concurrent acceptance, and instant claim. Check hiring availability on public posts and embeds and on the worker invitations page.

An offer needs its job, shift or availability window, rate basis, start location, requirements, expiration and current status. A worker should see the material terms before accepting. A manager should see what was accepted and when, including the terms version.

Define vacancy, pending offer, confirmed seat, waitlist, cancellation and release. Decide whether sending an offer reserves a seat and for how long. Implement one consistent capacity rule in invite, claim and accept flows. Specify what a manager can override and record the reason.

Make material changes after acceptance visible to both parties. Reuse the existing agreement and notification paths where available. Show pending acknowledgment separately from a confirmed obligation. Keep a message delivery failure from silently reverting an accepted offer.

Test two acceptances for the last seat, an acceptance at expiration, a withdrawn offer open on another device, and a changed pay rate. The roster, applicant timeline and hiring desk must agree. Claude should identify any policy choices requiring the owner’s decision.

## 08 · Roster, scheduling and launch readiness

**Approved implementation scope.** Build roster-by-day and a single readiness view atop existing check-in, staging and closeout. Distinguish unconfirmed, absent and unknown. Focus the launch action on what a manager can fix now.

Provide a shift roster with confirmed, checked-in, late, absent and released workers. A manager can see schedule conflicts, required credential status, start time in the work location, staging address, crew lead and whether the worker has a usable assignment.

Make each readiness blocker actionable. A missing brief opens the brief editor. A missing walkbook opens a cut scoped to that shift. An unfilled seat opens eligible candidates. Where a jurisdiction rule is unavailable, use the existing publishing or scheduling gate and show the appropriate escalation.

A changed staging point or shift time generates a versioned update. Show which workers acknowledged it. An offline phone may hold an older brief; indicate last successful sync without implying the worker has received the latest revision.

Exercise a shift spanning midnight, daylight-saving ambiguity, one worker on overlapping jobs and a last-minute venue change. Loads should be scoped and paginated for a large roster. Keep organizer-visible staffing facts separate from private worker location.

## 09 · Address sources and data coverage

**Approved implementation scope.** Use authorized CSVs and supported Census geocoding. Defer external address acquisition until a licensed coverage pilot exists. No inferred politics or expansion of current source-data access.

Start the cutting flow with a named, authorized source. Existing imports are the initial implementation path. A no-upload experience requires a provider with usable address points, permitted coverage, documented freshness and rights for the intended workflow. Track geography-specific coverage and acquisition cost.

Census aggregate estimates can provide area-level context. An estimate cannot establish the existence, location or political affiliation of a particular household. Keep regional statistics separate from dispatchable stops. Show provider, vintage and coverage for each layer. Keep unknowns explicit.

Show input rows, duplicate rows, rejected addresses, coordinates present, unmapped stops and already-issued doors. Preserve unit and source identifiers. Give staff a downloadable correction report scoped to their authorized fields. Never silently collapse a building’s distinct apartments.

For the pilot, enable the provider path only where approved data is available. If coverage or licensing is missing, keep manual import available and describe what is missing. Any party filtering requires separately authorized source data and explicit review of the repository’s current isolation rules.

## 10 · Full-screen drawing and map controls

**Approved implementation scope.** Integrate the existing full-screen drawing work from #264 once compatible. Keep the inline path, keyboard access and mobile draft preservation. Verify both modes against the same selected file.

Enter full-screen drawing from job walkbooks with job, shift and source visible. Provide pan, draw polygon, edit vertices, undo, redo, clear and fit-to-selection. Avoid accidental vertex placement during pan. Provide a deliberate finish action and a way back that preserves a draft.

At phone width keep tool controls reachable with one hand; move secondary map layers to a sheet. At desktop keep boundary editing and preview visible together. Distinguish map imagery from selected stops and unrelated neighboring doors. Provide a keyboard and list-based alternative for supported edits.

Validate at least three distinct vertices, nonzero area and supported geometry on both client and server. Specify treatment of boundary-touching stops and holes, cap complexity, and explain unsupported geometry before publishing. Protect a previous valid cut while an edit is incomplete.

Test pinch and pan, undo after dragging, cancel then reopen, tile service failure, empty polygon and a dense apartment block. Cross-check #264 before implementation. Document any draw mode or geometry that remains outside pilot scope.

## 11 · Live preview and filter accuracy

**Approved implementation scope.** Build a job-and-import-specific preview using the cut’s actual eligibility rules, including notOnJob, mapped coordinates inside the polygon, duplicate handling and file expiry. Existing countDoorsInArea counts distinct org addresses already on walkbooks; it has a different purpose. Preserve it. Compare real preview and commit on unchanged fixtures and exercise concurrent changes before adding the UI.

After drawing, show distinct eligible doors inside the boundary, excluded doors by reason and the proposed size of each walkbook. Separate rendered pin count from authoritative count. A map showing a sampled subset cannot calculate an exact selection total from those dots.

Use the same server-side eligibility predicate for preview and commit. Bind a preview version to org, job, shift, source revision, boundary and filters. Cancel or ignore out-of-order preview responses. Preserve the last valid result while a newer one is loading; clearly indicate its status.

Offer operational filters first: unassigned, previously attempted, revisit eligibility, mapped and selected source. Specify AND/OR behavior and missing values. Make active filters removable one at a time. Revalidate on submission when a different organizer assigns some of the doors.

Fixture: 1,200 mapped points, 300 displayed, a polygon containing 480 eligible stops, then 12 claimed concurrently. The first complete preview reads 480; commit must either present the updated 468 or apply an explicitly approved conflict rule. No duplicate assignment or silent whole-file fallback.

## 12 · Automatic cutting and walking quality

**Approved implementation scope.** Reuse merged #265 sizing and handout. Evaluate #268 separately on long-street transitions. Call the ordering heuristic approximate and retain manual correction.

Offer two inputs with plain meanings: maximum doors per book or desired number of books. With eight checked-in eligible workers, suggest eight books and let the manager override. Report unused capacity if only five eligible doors remain. Preserve deterministic output for identical source, geometry and settings.

Start with geographic proximity and street order already present. Inspect ridge lines, divided highways, river crossings, inaccessible compounds and long streets. Offer manual correction for obstacles the algorithm cannot see. Label route durations only when backed by a defensible model and display its assumptions.

Define hard constraints before optimization: every eligible stop once, no excluded stops, unit identity preserved, capacity respected and stable ordering. Compare candidate algorithms by budget violations, number of disconnected clusters, approximate transitions and manager corrections. Balanced counts alone cannot establish an efficient walk.

Benchmark 125 doors capped at 60; one long street whose last door lies far from its midpoint; disconnected clusters; incomplete coordinates; more workers than stops. Separate the isolated street-order draft from a routing-engine commitment. Pilot automated cuts against manually approved routes.

## 13 · Manual repair and versioned walkbooks

**Approved implementation scope.** Reuse split, join, move and take-back. Test concurrent edits and retain attribution of completed stops. Specify the proposed repair-history and expected-revision design with migration, legacy data and rollback before requesting owner approval.

Before issuing books, show each book’s doors, approximate area, assignee and any unmapped stops. Select a book on the map to highlight its list. Let a director move one stop, a selected group, or an entire book. Show before-and-after counts and retain an undoable local draft.

Define split, join, rename and boundary edits against stable stop IDs. If a polygon changes, show added and removed stops and their assignment state. A manager should choose how to handle previously issued work. Preserve closed stops and their original worker attribution.

Persist the cut revision, algorithm version, source version and manager edits. On conflicting changes show which book changed and reload its affected portion. Avoid holding a database transaction throughout interactive drawing. Publish the accepted plan atomically.

Rehearse 20 stops moved across books, two units at one coordinate, undo and redo, then simultaneous edits from two supervisors. Assert conservation of stops and an intelligible history. Judge the desktop and phone interaction separately.

## 14 · Dispatch, acknowledgment and no-shows

**Approved implementation scope.** Rehearse manual take-back and handout on supported data. Hired-but-absent differs from a worker who left the job. Never terminate employment as a workaround. Report unsupported no-show transitions. Design append-only acknowledgment separately; notification creation or delivery cannot establish device sync.

Pick assignees from the eligible roster with explicit controls for unavailable, unconfirmed or already assigned workers. Preview who receives which book and name any unfilled assignments. Offer a manual swap before send. Do not imply that an automatic handout reached every worker.

Separate assignment saved, notification sent, device synced, brief acknowledged and work started. Reuse existing worker-side entry points and offline indicators. Failed delivery should allow retry of the message while preserving the assignment identity.

For eight scheduled and seven present, keep finished work under the original worker. Preview redistribution of only unfinished eligible stops. If the absent person’s device later syncs, reconcile its outcomes against assignment revisions and flag conflicts for a supervisor. Retain original observations.

Try double dispatch, multiple supervisors redistributing, a worker removed after preview, network loss during send and delayed offline submissions. Every stop has at most one current owner for the shift; completed outcomes and pay attribution are traceable.

## 15 · Field supervision and communications

**Approved implementation scope.** Extend FieldBoard and FieldLive for dated readiness and exceptions. Job-linked messages and a worker help signal are distinct additions. Verify moderation and reports, notification audience and stale-data labeling.

During a shift the hiring desk should surface decisions that need a person: crew below minimum, unused books, workers needing assistance, unacknowledged brief and eligible revisit work. For every metric define its denominator, timestamp and scope. Hide empty sections when they add no decision.

Use reported events to show operational progress. When updates are delayed, show when the information was last received. Avoid presenting a worker’s approximate position or stale progress as current fact. Restrict access to the staff roles responsible for the shift.

Send an individual or crew update from context. Include the correct shift and reason, show the intended recipients and guard against duplicate sends. Respect communication preferences and existing message visibility. Preserve conversation continuity when a crew lead changes.

Test a suspended worker, a late offline batch, a manager switching job context and partial notification failure. A supervisor must be able to answer who needs help, which doors remain and when the available information was last refreshed.

## 16 · Validation, disputes and pay

**Approved implementation scope.** Audit the shipped pay review, disputes, export and funding flow using synthetic data. Validation uses field authority and pay approval uses pay authority. Test self-approval, cross-org isolation and retry behavior before proposing new code.

Tie reported work to the shift, assignment revision, accepted rate and supporting evidence. Show the employer which records require validation and why. Separate quantity reported, accepted, disputed and payable. Reuse append-only corrections and retain a clear explanation for the worker.

A reviewer should approve an eligible batch or isolate an exception. Display the monetary effect before committing. Confirm funding belongs to the responsible organization using the current ledger implementation. Verify funding and payout behavior against current code; earlier audits are leads to investigate.

Separate approval, processing, settled and failed states. Retries use stable operation keys. Reconcile provider outcomes that arrive after a timeout or in unexpected order. A correction after settlement creates an auditable compensating event following existing rules.

Synthetic acceptance: a door reassigned at noon, two offline submissions, one disputed result and a failed payout callback. Verify attribution, payable total and organization balance before and after retry. Never exercise production payouts during QA.

## 17 · Closeout, exports and repeat campaigns

**Approved implementation scope.** Connect existing walkbook and pay exports to an employer closeout view. Return unresolved work explicitly. Keep repeat-job duplication separate from a reusable template store.

At shift close show issued, attempted, completed, unresolved and eligible follow-up counts with definitions. Let the manager decide whether to return unattempted stops, create a revisit book or carry a shift forward. Preserve source identifiers for authorized firm reconciliation.

Export only fields allowed for the requester, job and purpose. Document column names, formats, time zone, source reference, outcome and assignment revision. If a file is incomplete or expired, explain why. A deletion or retention process must also cover derived exports and cached previews as applicable.

Closeout should identify unvalidated work or pending pay before final financial signoff. Permit operational closure and pending reconciliation to coexist if the existing model supports it. A repeated job may reuse a template or boundary while taking a fresh eligibility snapshot.

Verify identical source rows return to the correct records after an address spelling change, visits crossing midnight, and multiple attempts across shifts. Ask a pilot firm to reconcile one export without a developer interpreting the columns.

## 18 · Data contracts, concurrency and permissions

**Approved implementation scope.** Reuse existing locks. Show where each operation is serialized and which side effects are durable. Prove two-session behavior with database tests. Verify append-only enforcement for assignments separately from outcomes and validations. Do not infer durable idempotency from a UI-disabled button or advisory lock.

Inventory existing entities for organization membership, jobs, offers, shifts, address imports, books, holders, stops, work events and payouts. Map each proposed capability to existing records first. Propose a migration only for a demonstrated gap with compatibility and backfill details.

Design preview as read-only; publish accepts a preview reference or version plus user edits and an idempotency key. Dispatch and reassign take the expected revision. Return changed counts, affected book IDs and structured conflicts. Server derives organization and permissions from authenticated relationships.

Document invariants and enforcement location: unique current assignment per stop within the approved scope, authorized worker for the job, immutable historical outcomes, active source and consistent funding scope. Use database constraints or transactional checks for cross-request races.

Write a two-session test for simultaneous publish and reassign. Demonstrate retry after a timeout, old saved data and rollback of a partially failed cut. Review logs and telemetry for accidental addresses, candidate information or sensitive source fields.

## 19 · Performance, offline behavior and accessibility

**Approved implementation scope.** Measure current performance on named fixtures first. Reuse offline and accessibility tests. Report browser runs separately from unit tests; review the existing browser-test draft before adding a dependency.

Set proposed pilot budgets and measure them on actual fixtures: target a first map interaction within 3 seconds and a completed ordinary polygon preview within 2 seconds at p95 on the agreed device, network and dataset. Establish baseline first. Report cold and warm results separately.

Use a bounded rendering strategy for dense points. Keep authoritative counts server-side. Cancel stale requests, bound polygon complexity and inspect query plans before adding indexes. A failed map tile request should preserve the roster and list view. Avoid calculating a large cut repeatedly on each gesture.

Support keyboard navigation, usable touch targets, screen reader summaries of changes and high-contrast map selection. Coordinate a map alternative for users unable to draw; importing an authorized selection or choosing an existing boundary may cover the core task.

Test a slow Android handset and iPhone Safari, light and dark mode, text zoom, weak connection and airplane-mode reconnect. Verify the phone never silently submits a whole-file cut while its area map is loading. Capture both time measurements and observed user impact.

## 20 · Delivery sequence and dependencies

**Approved implementation scope.** Sequence changes on a Claude-owned draft branch or successive PRs available to that session. Record upstream SHAs. #266/#267 overlap in the hiring index and applicants page. Surface the hiring priority reason, subtract live offer reservations and include in-progress jobs in priority tests. Preserve sorting or document the proposed replacement.

Track A inventories all hiring entry points, resolves job and shift context and reconciles the hiring desk with #266. Track B follows the recruiter journey from draft publication through accepted offer and readiness. Track C connects full-screen editing (#264), authoritative preview (#260), sizing and handout (#265), then manual repair.

Track D covers absence, worker acknowledgment, offline conflicts and supervisor findings. Track E covers validation, organization-funded pay, exports and repeat-job setup. Begin the external address pilot only after provenance, licensing, coverage and operational ownership are established.

Each build PR should deliver one usable path behind existing rollout controls where appropriate. Include dependent PRs and base commit, affected routes, data changes, operator fallback and migration reversibility. Parallelize after shared contracts are agreed. Avoid competing edits to active branches.

First integrated draft should demonstrate a create-to-close shift using existing sources, with unfinished integrations distinctly identified. Prioritize wrong-org access, double assignment, incorrect pay and misleading preview ahead of visual refinements. Preserve the existing mobile dock throughout.

## 21 · Pilot, metrics and release decision

**Approved implementation scope.** Keep end-to-end pilot gates. Include unauthorized IDs, distinct units, delayed offline work, partially completed books, concurrent repair, funding isolation and the eight-to-seven scenario. Record exact results for shipped, mocked and blocked steps.

Recruit a petition manager, a crew lead and a first-time organizer for structured observation. Give them the same tasks without coaching. Record time, errors, workarounds and confidence before and after they inspect each proposed route. Use synthetic or specifically authorized pilot data.

Establish current time from territory receipt to first worker-ready walkbook, time to fill a replacement seat, share of generated books manually edited, duplicate ownership, support interventions, completed shifts and time to reconcile pay. Track dataset size and geocode coverage alongside results.

Proposed pilot gates: no cross-org access or lost outcome, zero duplicate active assignments in concurrency tests, export totals reconcile, users can repair a no-show without support, and at least two pilot managers can run the complete flow. Agree performance and usability thresholds after measuring baseline.

Roll out by organization and small cohort. Keep a switch to pause new cuts without losing already dispatched work. Document recovery for stale preview, unavailable provider, partial notification failure and payout exceptions. Assign a named release owner and verify rollback in staging.

## 22 · Claude and Codex review contract

**Approved implementation scope.** Claude returns the integrated draft with exact SHAs, diff boundaries, test commands, screenshots, missing gates and a rehearsal ledger. Codex reviews that draft, sends findings and the final build handoff to Claude, and checks the returned build.

Round 1 — Claude returns a written critique on this PR. For each chapter, state keep, revise, defer or missing, cite current source paths or active PRs, identify failure cases and rank proposed revisions. Explicitly identify any hiring surface the inventory missed. Return unanswered product decisions and a suggested build order.

Round 2 — Codex checks the critique against current master, updates the plan and posts a disposition for each material suggestion. Unresolved choices must state their operational impact. Send Claude the approved plan revision and defined scope for an integrated draft, with existing branches and owners identified.

Round 3 — Claude builds the draft and returns the PRs, base/head SHAs, migration or rollout notes, automated evidence, real phone and desktop screenshots where available, and results from the end-to-end rehearsal. Report skipped tests and mock providers. Draft status remains visible until Codex reviews the implementation.

Round 4 — Codex reviews the actual diff and runs available checks, traces permission boundaries and retries, verifies the eight-to-seven scenario and identifies defects by severity. Send Claude an actionable build brief referencing the reviewed head. Claude implements the fixes and final build; outstanding review or deployment decisions remain explicit.