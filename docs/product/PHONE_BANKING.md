# Phone banking

Status: being built in slices, **switched off**. No worker or organization can post or see a phone job until the
last slice switches it on (`PHONE_BANKING_LIVE` in `src/lib/jobs.ts`), and the database refuses every phone job until
that slice widens its check (`Job_activity_live`, `prisma/p3-sectors.sql`).

Asked for by Caden (founder direction, Oct 23 2026; docs/product/EXPANSION_UX_ROADMAP.md, "Phone Banking"). Approved
Dec 2026: "Approve, allow per-call pay". Pay is per conversation reached, **never per dial**.

## Slices

1. **Rules (merged, #261).** `JobType` PHONE. A phone shift counts calls made (CALL) and conversations reached
   (CONTACT); doors and signatures are refused on it. Per-unit pay on a phone shift is verified conversations × rate.
   A conversation can't outnumber the calls logged.
2. **Posting (this slice, switched off).** The job builder offers "Phone banking" with a required choice of where the
   calls are made: **Remote / work from home** or **Office / on site**. The job card and page say which.
3. **The shift day.** A remote shift starts and ends without any location check; an on-site shift checks in at the
   office. Calls and conversations are logged as slice 1 counts them.
4. **Record and switch.** Phone work on the verified record, kept apart from doors and signatures; the database
   check widened; the switch set to true.

## What a phone job says (slice 2)

Stored in the job's existing `launch` field under `phone` (no new column):

| Field | Remote | On site |
| --- | --- | --- |
| Where the calls are made (`workMode`) | `REMOTE` | `ONSITE` |
| Calling hours (start and end) | required | required |
| Time zone of those hours | required | required |
| What the caller needs (phone, computer, headset, internet) | required | optional |
| Office address | none | required |
| How to check in at the office | none | optional |

- Calling hours must fall between 8:00 a.m. and 9:00 p.m. That is the federal limit for telephone solicitation, in
  the time zone of the person called. Political calls are generally outside that rule; Turfcut applies it to every
  phone job as its own policy. The job states its own time zone; callers still follow the called person's
  local time.
- A phone job has no staging points and never asks for a worker's location. Remote work never needs GPS.
- Phone jobs are political for now, like every live job (the sector question is its own slice).
- Volunteer jobs stay door-to-door canvassing only.
- No dialer, no contact lists, no call recording: out of scope (roadmap item 6).

## For Caden

- **Where the setup is stored (needs your OK: working agreement 8).** No new column: the calling hours, time zone,
  equipment and office live in the job's existing `launch` JSON under `phone`, and the place of work in the existing
  `workMode` column. That is a new stored shape the publish gate reads, so it is a data-model choice for you. The
  alternative is a dedicated column (`phoneSetup`) via a SQL file. A change to a phone job's hours or office is
  announced to workers as "how each day starts" for now.

- **Jurisdiction of a remote job.** A remote phone job still picks a rule profile and its city and state, like any
  job, so the jurisdiction hard stop (working agreement 6) holds unchanged. For remote work that place is the one
  the organization files the job under, not where each caller sits; Turfcut never asks a worker where they are.
  Counsel may want a different rule for remote calling. Say if so.
- **Calling hours.** The builder holds them to 8 a.m.–9 p.m. (federal). Some states are stricter; those rules
  belong on the rule profile, a later slice.
