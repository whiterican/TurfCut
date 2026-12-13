# Volunteers: plan and schema proposal

Status: **approved by Caden, Nov 25 2026; built in slices 1–5c.** The code's switch is on; volunteering is open in a
place only once staff tick "Volunteer (unpaid)" on that place's rule profile, on counsel's word: see "Switching it on".

Asked for by Caden, Nov 25 2026: "a volunteer system so people can volunteer to knock doors outside of paid gigs".

## Decided by Caden (Nov 25)

1. **Paid and volunteer for the same organization: no.** A person cannot do both.
2. **Who sees volunteer history: the worker chooses.** Private unless they decide to show it.
3. **Volunteer work counts on the verified record:** yes, shown apart from paid work.
4. **Who can volunteer:** existing worker accounts. No lighter sign-up in the first version.
5. **Hired later (asked the same day):** someone who has volunteered for an organization may later be hired by it
   for pay. From then on they cannot volunteer for it, and their open volunteer sign-ups with it end.

## The idea

A volunteer opportunity is a job with no pay. The organization posts it, people sign up, and from there it is a
normal job: shifts, check-in, turf, the Field map, reviewed and verified doors. Pay never applies.

First version: **door canvassing only**. Petition circulation by volunteers has its own state rules and is not
offered. Jobs in the private sector cannot be volunteer jobs (that sector is not live today either).

## Schema changes to approve

Two changes, no new tables.

1. **`CompensationMethod` gains `VOLUNTEER`.**
   A job with this method has no pay rate. It rides the existing rule that a job's pay method must be one its
   jurisdiction's rule profile lists (`rules.compensationAllowed`): no profile lists `VOLUNTEER` today, so a
   volunteer job cannot publish anywhere until Turfcut staff add it to a profile on counsel's word. That is working
   agreement 6 (jurisdiction hard stop) with nothing new to build.

2. **`WorkerSharing` gains `volunteerAudience ShareAudience`, default `NOBODY`.**
   The worker's own setting for who may see their volunteer history, beside the existing audiences. Like the others
   it is a new version each time it changes (append-only, working agreement 3).

Database rules that go with them (SQL in `prisma/v1-volunteers.sql`, run on the live project by Caden's word before
the code deploys, and safe to run twice):

- A volunteer job must have no pay rate; a paid job is unchanged.
- No payout row can be written for volunteer work, whatever the code does: a pay line is refused if the
  engagement, the shift or the approval it names belongs to a volunteer job.
- Volunteer jobs are door canvassing in the political or nonprofit sector only.
- **Added while building slice 1, for Caden's nod:** once anyone has ever applied to a job, been invited
  to it or been hired on it (including people who later withdrew or were declined), it cannot change between paid
  and volunteer. Otherwise a paid job with a crew could be turned into an unpaid one under
  them, or a volunteer job could start paying people who signed up to volunteer. The organization closes the job
  and posts a new one. The app says so on the form; the database refuses it whatever the code does.

The file was rehearsed by hand on a local database that predates it (existing jobs, payouts and sharing rows): it
ran clean twice, left every paid job untouched, and every existing sharing row came out as `NOBODY`. That run is
not in the repo's tests, which only re-run the file on a database that already has everything.

**Order matters.** The code reads the new sharing column, so the SQL has to be on the live database before any
deployment serves this code. Preview deployments use the live database too: until the SQL is run, this branch's
preview fails on Sharing, Matches and shared scorecards. Running the SQL first is safe for the code live today.

## Rules in the app

- **Paid or volunteer, never both, per organization.** A worker who has any paid engagement with an organization
  (applied, invited, offered, hired or worked, at any time) cannot sign up to volunteer for it. A worker who has
  volunteered for an organization can still be hired by it for pay; from then on they cannot volunteer for it, and
  their open volunteer sign-ups with it end (a new event each, nothing rewritten). This is the strict reading of
  decision 1. Whether the law needs "at any time" or only "at the same time" is a question for counsel; loosening
  it later is a one-line rule change.
- **Never a political signal.** Volunteer history is not used by matching, ranking or any fit signal, with or
  without the sharing setting (working agreement 4). The setting only decides who may *see* it.
- **Seen by default by two parties only:** the worker, and the organization they volunteered for (it scheduled and
  reviewed that work).
- **No pay anywhere.** No pay rate on the job, no pay line on a reviewed shift, nothing in Pay, statements,
  earnings or disputes. A reviewed volunteer shift still gets its validation, so the doors are verified.
- **Always labelled.** "Volunteer" on the job card, the job page, the shift, the Field board and the worker's
  record, so unpaid work is never read as a paid gig, and the other way round.
- **No universal score** (working agreement 5): volunteer totals are shown as their own counts, never blended into
  a rate or rank.

## Slices

Each is its own reviewed PR, in this order.

1. **Schema and rules.** The two changes above, `prisma/v1-volunteers.sql`, the publish rule (no rate; canvass
   only; method must be listed by the profile), a reviewed volunteer shift writes its validation and no pay line,
   acceptance suite `vol`.
2. **Posting and finding.** The job builder offers "Volunteer (unpaid)"; cards, the feed, the job page and embeds
   say "Volunteer"; a feed filter.
3. **Signing up.** "Volunteer" in place of apply/claim wording; the paid-or-volunteer rule on every way an
   engagement starts (apply, claim, invite, offer, accept); what the organization sees in Applicants.
4. **The day and review.** Shift page and Field board labels; review writes the validation and no payout; Pay,
   statements and earnings leave volunteer shifts out.
5. **Record and sharing.** The worker's record shows volunteer work apart from paid work; the Sharing page gains
   the volunteer setting; shared views honour it; matching ignores it. **Then the switch:** the staff rule-profile
   form gains the "Volunteer (unpaid)" box.

## Switching it on

Two locks. The first opened with slice 5c; the second is per place.

1. **A switch in the code** (`VOLUNTEERING_LIVE` in `src/lib/jobs.ts`, `true` since slice 5c). Setting the
   environment variable `TURFCUT_VOLUNTEERS=0` stops it again, in any environment: an emergency stop that can only
   restrict (any value but empty, `1`, `on` or `true` stops it, so a typo fails safe; docs/OPERATIONS.md has the
   steps). While stopped, the form refuses a volunteer job, a stored one cannot publish, and staff cannot list
   `VOLUNTEER` on a new rule profile version, whatever a request carries. Volunteer jobs already published keep
   running and taking sign-ups, and move onto a newly approved version as usual (the stop is never part of the
   rules check, so it can't freeze them); they can't be edited or republished until the stop is lifted.
2. **The rule profile.** A volunteer job publishes only where the place's profile lists `VOLUNTEER`. The only way to
   list it is the "Volunteer (unpaid)" box on the staff rule-profile form, which asks for counsel's word first, and
   a new profile version goes through the usual staff approval.

Volunteering is on in a place when Turfcut staff tick the box for that place's profile on counsel's word, and
nowhere else. No profile lists it today.

For Caden: the job builder's "Volunteer (unpaid)" pay option and the feed's volunteer filter show everywhere now,
although no profile lists volunteer work yet. An organization that picks it is told at publishing that the place's
rules don't cover volunteer work. If you'd rather hide both until some approved profile lists it, say so; it is a
small change.

### Gaps the slices closed (why the switch stayed off until 5c)

- ~~Slice 2: the job builder has no volunteer option, and would turn a volunteer draft into an hourly one on save.~~
  Closed by slice 2: the builder offers "Volunteer (unpaid)" while the switch is on, and on any job already stored as
  one (so a save never turns it hourly). The rate field goes for a volunteer job, cards and the job page say
  "Volunteer" where the pay would be and never "gross", and the feed has a "Volunteer" chip (shown once the switch is
  on) over `?pay=volunteer` / `?pay=paid`.
- ~~Slice 3: nothing yet stops a person being paid by and volunteering for the same organization.~~ Closed by slice 3:
  every way a volunteer place starts or moves on (apply, claim, invite, offer, accept) is refused, under the worker's
  lock, to someone with any engagement on one of the organization's paid jobs, in any state; each side is told why
  in its own words, and the job page shows the reason in place of the sign-up buttons. A paid hire (an instant
  claim, or an accepted invitation or offer) ends the worker's volunteer sign-ups with that organization: each gets a
  new history line saying why (withdrawn, or declined for an unanswered invitation or offer), and its shifts not
  checked in and not yet over are cancelled: excused on the scorecard if not yet begun, late if begun. A shift under way
  makes the hire wait for the check-out; a shift whose time passed without a check-in is left as it stands. A
  volunteer job's buttons read "Sign up to volunteer" and "Volunteer for a spot". On a paid job the worker is told,
  before joining or accepting, how many volunteer sign-ups with the organization it would end. An unanswered
  volunteer invitation or offer is recorded as declined; anything else as withdrawn.
  Left for slice 5, with the rest of what the organization sees: a volunteer label in Applicants (the job itself is
  already labelled there). The rule is enforced by the app, under the worker's lock, with no database rule behind it:
  a trigger would be a schema change and needs your word.
  **For Caden:** as this doc's own words say ("applied, invited, offered…"), a paid invitation counts as paid work
  even if the worker never answered it or declined it, so one paid invitation ends that person's volunteering for the
  organization for good. The review pointed out this differs from the app's usual reading that an invitation alone is
  the organization's act, not the worker's. Counting only paid work the worker took up (applied, claimed, accepted)
  is a one-line change; say which you want.
  **For Caden:** a volunteer sign-up still counts as the worker's own act for the "organizations you apply to, claim
  a spot with or accept an invitation from" sharing audience, as the consent's words read (signing up is applying).
  It is also what lets the organization open its volunteer's profile to schedule them. Leaving it out would need
  new consent wording; say if you want that.
- ~~Slice 4: the shift page still shows a pay step; earnings would list a volunteer shift at $0; a pay dispute could
  be opened on one; job cards answer "is this payable" as if every job paid.~~ Closed by slice 4:
  - **Shift page:** a volunteer shift's steps end at its review, with no payout step after it, no pay estimate, and
    no "Pay disputes" contact.
  - **Earnings:** volunteer shifts are left out entirely, not shown at $0; statements were already built from pay
    lines, which volunteer work never has.
  - **Pay disputes:** refused on a volunteer shift, with the reason.
  - **Job card:** asks "Pay" and "What gets verified" in place of "What you're paid" and "What counts as payable",
    with no disputes contact.
  - **Field board and review queue:** the job reads "Volunteer".
  **For Caden:** a paid review becomes final once its pay is approved for payment. A volunteer review has no pay line,
  so it stays open to re-review, as slice 1's tests already expect. Nothing is owed on it, so this seems harmless. Say
  if you'd rather it close after a set time.
- Slice 5: ~~the scorecard, shared scorecards, Matches and Applicants would show volunteer work to people the worker
  has not chosen.~~ Closed by slice 5a: the scorecard, and so every view built from it (Matches, Applicants, hiring
  snapshots, shared scorecards, the organization's worker page and the preview), reads paid work only. Volunteer
  work is its own record of counts (verified shifts, hours, doors, contacts, organizations), never a rate or a
  show rate, on the worker's own profile only; the data export says which shifts and engagements were volunteer work.
  ~~Still open for slice 5b: the sharing setting, and a volunteer label in Applicants.~~ Closed by slice 5b:
  - **Sharing:** Who sees what and the first-run setup gain "Volunteer work", Nobody by default, with the same three
    audiences. The wording is a new version (`v5-2026-12-13`), so every worker is asked again; their choices stay in
    force meanwhile. The wording says that signing up to volunteer counts as applying, for every setting on the page.
  - **What an organization sees:** only when the worker shares it, and then totals only (verified volunteer shifts,
    hours, doors, contacts, how many organizations). Never which campaigns or organizations, nor dates: which
    campaigns someone volunteered for could say what they believe (working agreement 4). It is still never part of
    the scorecard, Matches, Applicants' columns or any ranking.
  - **Labels:** the Applicants page of a volunteer job and its Desk row say "Volunteer".
  - **Political fit counts paid work only.** Its consent's words name applying, claiming and accepting, never
    volunteering, so a volunteer sign-up never shows an organization the worker's political-fit answers (not on the
    worker page, the applicant page or the hiring snapshot). The job page says so on a volunteer job.
  **For Caden:** organizations see volunteer totals, never campaign names, even when the worker shares. Showing names
  would need new consent wording; say if you want that.
  **For Caden:** letting volunteer organizations see political-fit answers would need a new political-fit wording
  version (everyone asked again); it is left out until you say.
  **For Caden:** the new sharing wording asks every worker to confirm again, and a findable worker drops out of
  Matches until they do. That happens with any wording change; it lands just before volunteering is switched on.

## Not in the first version

- Sign-up without a worker account, or a public volunteer link.
- Volunteer petition circulation.
- Hour certificates, expense reimbursement, or anything of value given to volunteers. (Reimbursement would touch
  the pay ledger and campaign-finance reporting; it needs its own decision.)
- Notifications specific to volunteering.

## For counsel

- Whether a campaign's paid worker may volunteer for the same campaign at another time, and if so under what
  separation (the app blocks it entirely until told otherwise).
- Per state: whether volunteer door canvassing needs anything the rule profile should record (registration,
  badges, disclaimers), before `VOLUNTEER` is added to that state's profile.
