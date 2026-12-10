# Turfcut

The marketplace for political field work — petition signature gathering first,
canvassing second. Companies post jobs, workers (1099 contractors) apply or get
invited, shifts get worked and verified, approved earnings pay out in-app.

Patent pending. Built milestone-by-milestone; see `CLAUDE.md` for the working
agreements and the build plan for the full roadmap.

## Prerequisites

- Node 22 (see `.nvmrc`; `nvm use` picks it up) and npm
- A Supabase project (see "What needs Caden" below)
- No Supabase account yet? The app still typechecks, builds, and boots —
  auth/DB features show a clear "missing env" message until keys are set.

## Setup

```bash
npm install

# 1. Copy env template and fill in (see "What needs Caden")
cp .env.example .env.local

# 2. Create the database schema (needs DATABASE_URL and DIRECT_URL)
npm run db:push

# 3. Seed: 1 org, 3 workers, 1 jurisdiction, 1 job, sample shift + payout
#    (idempotent — safe to re-run)
npm run seed

# 4. Run it
npm run dev   # → http://localhost:3000
```

## Scripts

| Command            | What it does                              |
| ------------------ | ----------------------------------------- |
| `npm run dev`      | Start dev server                          |
| `npm run build`    | Production build                          |
| `npm run start`    | Start production server                   |
| `npm run typecheck`| `tsc --noEmit`                            |
| `npm run lint`     | ESLint                                    |
| `npm test`         | Vitest (run once)                         |
| `npm run seed`     | Seed the database (`prisma/seed.ts`)      |
| `npm run seed:demo-accounts` | Demo logins, dedicated demo project only (`prisma/demo-accounts.ts`) |
| `npm run db:push`  | Push Prisma schema to the database        |
| `npm run db:generate` | Regenerate the Prisma client           |
| `npm run test:acceptance` | Data-layer checks on a real Postgres (`tests/acceptance/`) |

CI (`.github/workflows/ci.yml`) runs on pushes to `master` and on every PR:
`prisma generate` → `prisma validate` → typecheck → lint → test → build,
using dummy env values (no real DB touched); a second job runs the
acceptance checks against a throwaway Postgres 16 service.

Acceptance checks (`tests/acceptance/`): each script gets a fresh database
built from `prisma/supabase-manual-setup.sql` plus the seed and exercises
the data layer end to end (locks under contention, append-only rules, pay
lines and transfers, offline sync ordering, corrections, closure, export).
Locally: `PGURL=postgresql://postgres@localhost:5432 npm run test:acceptance`
(add `PGQUERY="?host=/tmp"` for a Unix socket). They drop and recreate
`turfcut_acc_*` databases on that server and leave them for inspection.
They run as the connection role through Prisma, as the app does, so they
exercise the locks, triggers and data rules, not the RLS policies.

## What needs Caden (only you can do these)

1. **Create a Supabase project** at https://supabase.com (free tier is fine).
2. **Copy three values** from the Supabase dashboard into `.env.local`:
   - Project URL → `NEXT_PUBLIC_SUPABASE_URL`
   - Publishable key, or the legacy anon key → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - A secret key, or the legacy service_role key (Project Settings → API
     Keys; keep it secret) → `SUPABASE_SERVICE_ROLE_KEY`. The app hands both
     straight to Supabase's client libraries, which accept either kind.
3. **Copy the Postgres connection strings** (Project → Connect) into
   `.env.local`: `DATABASE_URL` for the running app and `DIRECT_URL` for the
   Prisma CLI. Locally they can be the same. See **Deploying to Vercel** for
   which one goes where in production.
4. **Run the schema + seed:**
   ```bash
   npm run db:push
   npm run seed
   ```
5. **Sign-in links and email confirmation:**
   - Set `SITE_URL` to the app's public address (e.g. `https://app.turfcut.com`)
     in the hosting environment. Without it, production refuses to send
     sign-in links rather than trusting the request's Host header.
   - Supabase → Authentication → URL Configuration → **Redirect URLs**: add
     `<SITE_URL>/auth/confirm` (exact — avoid wildcards).
   - Optional but recommended for field phones: in Supabase → Authentication
     → Email Templates, change the **Magic Link** and **Confirm signup**
     links to `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email`.
     That style works even when the email opens in a different browser than
     the one that asked for it.
   - **Member invites (C1) need it:** set the **Magic Link** template as above
     and the **Invite user** template to
     `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite`.
     Invites are sent server-side, so the default link style can't complete
     them. The pilot uses Supabase's built-in sender; switch Authentication →
     SMTP to a real provider before scaling beyond the pilot.
     Invites rely on **Confirm email** being on (below): an invite is matched
     to the address the person has proven they own.
   - Keep **Confirm email** turned on in production (Authentication →
     Providers → Email). Accounts are only created after the address is
     confirmed; with confirmation off, sign-up necessarily reveals whether an
     email is already registered.
   - Preview deployments run in production mode too: give each one its own
     `SITE_URL` (and add its `/auth/confirm` to Redirect URLs), or sign-in
     links stay disabled there.
6. **Campaign pages (S1)** — before deploying the S1 code. (Done on the
   live project on Oct 12: both migrations applied and the bucket created.)
   - Run `prisma/s1-social.sql` in the SQL editor, **after** the pending
     queue (the M5/M6 live SQL, then the C1–C4 files in order). It's safe
     to run again.
   - Then `prisma/s2-social.sql` (S2: follows and likes), right after it,
     before deploying the S2 code. Also safe to run again. Nothing to
     create in Storage for S2.
   - Then `prisma/s4-briefing.sql` (S4: supporting facts, scripts,
     questions and guides). Also safe to run again. (Applied to the live
     project on Oct 12.)
   - Then `prisma/s2-notices.sql` (S2.4: notices of followed campaigns'
     posts) and `prisma/m8-slots.sql` (M8.2: open shifts), each before
     deploying its code. Both are safe to run again.
   - Then `prisma/m9-money.sql` (M9: dispute threads, receipts,
     statements), and deploy the M9 build right after: it numbers the
     existing transfers and until the new code is live, sending pay fails
     (approving and everything else keeps working). Safe to run again.
   - Then the three M10 files, in this order, all before deploying the M10
     build, each safe to run again: `prisma/m10-admin.sql` (the staff flag
     and ledger, organization approvals, jurisdiction versions),
     `prisma/m10-verification.sql` (campaign verification) and
     `prisma/m10-roles.sql` (organization roles; it also replaces the chat
     access trigger). Then make your own account staff (see **Turfcut
     staff** below). The roles file adds an enum value, so run it as its
     own paste (the Supabase editor runs the first statement outside the
     transaction).
   - Then `prisma/p1-discovery.sql` (P1.6: saved and hidden jobs on the
     feed), before deploying the P1.6 build. Safe to run again.
   - Then `prisma/c3-provides-training.sql` ("We provide training" on
     jobs, PR #187), **before** deploying the build that reads
     `Job.providesTraining`: until it runs, job pages and hiring fail.
     Safe to run again.
   - Then `prisma/f1-signature-undo.sql` (the signature counter's "Take
     back 1"), **before** deploying the build that records it: until it
     runs, a phone's batch holding a take-back fails whole and keeps
     retrying, the +1s with it. It adds an enum value, so run it as its
     own paste. Safe to run again. Once take-backs exist, don't roll the
     code back past it: the older build can't read those shifts.
   - Then `prisma/f2-location-sharing.sql` (the counter's opt-in "Share my
     area"), the same way: its own paste, before the build that records it,
     and no rolling back past it once a worker has turned sharing on.
   - Then `prisma/pb1-phone-banking.sql` (phone banking, still switched
     off), as its own paste because it adds an enum value, and then
     `prisma/p3-sectors.sql` again (its trigger now names phone banking).
     Both are safe to run again. Until it runs, nothing breaks: no build
     sends PHONE to the database while phone banking is off.
   - Storage → New bucket **`campaign-media`**, set to **public**, with a
     file size limit of **2 MB** and allowed MIME types **image/png,
     image/jpeg**. Campaign avatars and header images go there. The app
     removes location and camera details before storing, and checks size
     and type itself too; the bucket limits are a second line.
7. **Payouts (M5)** — optional until you want to send real (test) money:
   - Create a Stripe account and turn on **Connect** (Express accounts),
     in **test mode**.
   - Developers → API keys → copy the secret key into `STRIPE_SECRET_KEY`.
   - Developers → Webhooks → add an endpoint at
     `<SITE_URL>/api/stripe/webhook` for `transfer.created` and
     `transfer.reversed`, and copy its signing secret into
     `STRIPE_WEBHOOK_SECRET`. (Optional: a second endpoint listening to
     **connected accounts** for `account.updated` — the app also re-checks
     a worker's setup on its own.)
   - Transfers come out of Turfcut's Stripe balance, which organizations
     fund by invoice. In test mode, add test funds in the Stripe dashboard.
   Without these keys the app still records, approves, disputes and exports
   pay; the **Pay** button explains that Stripe isn't connected yet.
6a. **Credential proof photos (C3.6b)** — optional until workers should add
   photos of their Colorado training certificate:
   - Run `prisma/c3-hiring.sql` (it creates the private `credential-proofs`
     bucket). Check Supabase → Storage shows it with **Public: off**; only
     the server reaches it, with the service-role key.
   - Generate a key on your own machine with `openssl rand -base64 32` and
     set it as `CREDENTIAL_PROOF_KEY` in Vercel (Production and Preview). It
     encrypts the photos and nothing else; keep a copy somewhere safe, since
     losing it makes the stored photos unreadable. Never paste it anywhere
     else.
   - Set `CRON_SECRET` in Vercel (any long random string) so the daily
     photo purge in `vercel.json` can run.
   Without these, the credentials page says photos aren't available yet, and
   nothing else changes.
8. **Going live on Vercel**, in this order:
   1. **One Vercel project for the site.** Importing the repo twice makes two
      projects that both build every push, and settings added to one never
      reach the other. Keep one; delete the other (its Settings, at the bottom).
   2. **Bring the live database up to date first** (the upgrade notes below,
      or the catch-up file from the latest handover). Pages that read new
      tables fail until it's done.
   3. **Settings → Environment Variables**, ticked for **Production**:
      `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
      `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL` (the transaction pooler,
      port 6543; see **Deploying to Vercel**), `SITE_URL` (the public
      address, e.g. `https://turf-cut.vercel.app`) and
      `CLIENT_IP_HEADER=x-vercel-forwarded-for`. Tick Preview too for all but
      `SITE_URL` if you'll test previews (each preview needs its own, item 5).
      The app reads exactly these names. Supabase's Vercel integration adds
      differently named ones (`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`,
      `SUPABASE_SECRET_KEY`, `POSTGRES_PRISMA_URL`), so add the app's names
      as well, with the same values: the publishable key (or legacy anon key)
      as `NEXT_PUBLIC_SUPABASE_ANON_KEY`, a secret key (or legacy
      service_role key) as `SUPABASE_SERVICE_ROLE_KEY`, and `DATABASE_URL`
      from Connect → Transaction pooler (or a copy of `POSTGRES_PRISMA_URL`
      once you've checked it's port 6543; a copy doesn't follow later
      password changes).
   4. **Redeploy after any settings change** (Deployments → ⋯ → Redeploy).
      Settings only reach new deployments, and the `NEXT_PUBLIC_` ones are
      baked in when the site is built.
      The server's region comes from `vercel.json` (`cle1`, Cleveland, next
      to a Supabase project in us-east-2) and overrides the dashboard's
      Function Region; change it there if the database moves.
   5. **Use the project's public domain.** With Deployment Protection on
      (the default for new projects), every other address, per-deployment URLs
      and `<project>-<team>.vercel.app` included, sits behind Vercel's own
      login, so field phones can't open them.
   6. **Supabase → Authentication → URL Configuration:** Site URL = `SITE_URL`,
      and add `<SITE_URL>/auth/confirm` to Redirect URLs. Set the email
      templates as in item 5 above.
   7. **Check it:** open `/login` and sign in.
      - A missing setting is named on the page ("Sign-in isn't configured on
        this server yet (DATABASE_URL).") and in Vercel → Logs
        (`[turfcut] sign-in refused: not configured (DATABASE_URL)`). Member
        invites do the same for `SUPABASE_SERVICE_ROLE_KEY` and `SITE_URL`.
      - "Sign-in is briefly unavailable" for a password sign-in, with every
        setting present, means the database is behind: most often
        `prisma/rate-limit.sql` hasn't run (step 2). Logs show
        `[turfcut] rate limiter error`.
      - Signing in seems to work but lands back on the login page: the
        address or password in `DATABASE_URL` is wrong, or the database is
        behind. Logs show the database error that says which.

**Already set up under M0?** Upgrade the live database for M1 by pasting,
in order, `prisma/m1-migration.sql`, `prisma/m1-profile-migration.sql`, then
`prisma/manual-seed.sql` (adds the seeded shift's check-in, pause, check-out
and batch-count events; existing rows are left alone). The migration stops
without changing anything if duplicate consent versions already exist.

**Already on M1?** Paste `prisma/m2-migration.sql` once. Every new column is
nullable or defaulted, so existing rows stay valid. Then, in the app, an
owner signs the contractor terms and an owner or compliance lead records the
classification review under **Organization settings** — no job publishes
until both are on file.

**Already on M2?** Paste `prisma/m3-migration.sql` once (nullable columns
only; safe to re-run).

**Already on M3? Messaging (M4)** — in the Supabase SQL editor:
1. Run `prisma/m4-0-rls-lockdown.sql` (turns on row-level security for every
   existing table and takes back the browser roles' default access — the app
   itself is unaffected; it connects as the database owner). Safe to re-run.
2. Run `prisma/m4-migration.sql` once (chat tables, append-only triggers,
   access-ending triggers, the policies Realtime uses).
3. Turn on Realtime for messages:
   `ALTER PUBLICATION supabase_realtime ADD TABLE "public"."Message", "public"."MessageRevision";`
4. Check the app's database login bypasses row-level security (should say `t`):
   `select rolbypassrls from pg_roles where rolname = current_user;`
5. Storage → **New bucket** → name `chat-attachments`, **Public: off**. The app
   uploads through the server only and hands out 60-second download links.

Without steps 3 and 5, chat still works: threads refresh every 15 seconds
instead of instantly, and attaching a document fails with a clear error.

**Already on M4?** Run `prisma/m4-1-hardening.sql` (safe to re-run): browsers
can read only chat ids and times (never message text), a deleted message
disappears for everyone, chat history can't be truncated, consent and
metric versions can't be edited, and deleting a worker no longer erases
them (a worker with history can't be deleted). It gives up after 5 seconds if the
database is busy; just run it again.

**Payouts (M5)** — in the Supabase SQL editor, run
`prisma/m5-migration.sql` once. It turns `Payout` into an append-only pay
line with a status log, adds the transfer, dispute and webhook tables, and
blocks updates and deletes on all of them. It stops without changing
anything if an existing payout can't be traced to an organization or has a
negative amount, and gives up after 5 seconds if the database is busy. Any
unpaid payout from before M5 comes over on hold with no approval: finance
checks its amount, releases it, and it's approved again (by two people)
before it's paid. Then run `prisma/m5-1-history-lock.sql`: the database
refuses edits and deletes of work events, shift reviews and the audit log,
as it already does for messages and pay (safe to re-run).

Until steps 1–4 are done, `npm run dev` boots fine and the login/signup pages
render. While the Supabase URL and key or `DATABASE_URL` are unset, sign-in
and sign-up say which is missing and create nothing. Once they're set but
before step 4 has run, a password sign-in reads "briefly unavailable": the
database has no tables yet.

## Project layout

```
src/
  app/
    page.tsx            # landing
    login/              # worker/company login
    signup/             # signup + role selection (worker vs company)
    dashboard/          # worker: Today (saved for offline); org roles go to their desk
    profile/            # worker: scorecard, experience, fit summary
    profile/preferences # worker: 6-step political-fit consent flow
    workers/            # company: worker directory + authorized view + invite
    jobs/               # worker feed / org job list, builder, job page
    shifts/             # worker calendar + field day; supervisor custody/review
    earnings/           # worker: pay per campaign, disputes, payout setup (M5)
    pay/                # owners/finance: approve, hold, disputes, pay, export (M5)
    api/stripe/webhook  # Stripe events (M5)
    org/settings/       # publish-gate records, legal contact, jurisdictions
    api/workers/[workerId]/scorecard  # GET scorecard JSON
    api/jobs/…          # jobs, publish, applications, claims, invitations
    api/engagements/[engagementId]/accept
    api/shifts/…        # schedule, check-in, events, closeout, sync, corrections
  components/           # ScorecardPanel, ExperienceList/Form, PreferencesFlow, FitSignals,
                        # JobForm, JobCard, SnapshotView, ActionButton,
                        # TurfMap (Leaflet), ShiftProgress, FieldDayActions
  lib/
    env.ts              # env access with clear missing-var errors
    db.ts               # Prisma client singleton (lazy)
    auth.ts             # getSessionProfile / requireRole / requireAuth
    metrics.ts          # pure scorecard formulas (tested)
    scorecard.ts        # scorecard derived from work events, with explanations
    experience.ts       # experience validation + verified totals
    political-fit.ts    # preference validation + employer view (never inferred)
    political-fit-data.ts # append-only consent versioning
    access.ts           # who may view a worker
    jobs.ts             # job validation, publish gate, card answers, exclusions
    jobs-data.ts        # create / publish (locked, audited) / feed
    engagements.ts      # apply / invite / claim / accept rules + hiring snapshot
    engagements-data.ts # engagements under a per-job lock
    field-day.ts        # shift rules: check-in, custody, logging, review
    field-day-data.ts   # scheduling, shift actions, ops view (locked)
    pay.ts              # pay calculation, line status replay, dispute rules (M5)
    offline-sync.ts     # offline field actions: shapes, clock correction, limits (M6)
    offline-queue.ts    # the phone's queue of field actions (M6, browser)
    pay-data.ts         # pay lines, approvals, disputes, pay runs, export (locked)
    payout-provider.ts  # Stripe Connect (lazy client; tests use a fake)
    supabase/           # browser / server / proxy clients
  proxy.ts              # session refresh (Next.js 16 convention)
prisma/
  schema.prisma         # all core tables + enums
  seed.ts               # seed data (idempotent)
  seed-fixture.ts       # seeded shift's events, shared with the tests
  manual-ddl.sql        # Prisma's table DDL only — no triggers, CHECKs, partial
                        # indexes or RLS; use supabase-manual-setup.sql for a real DB
  m1-migration.sql      # M0 → M1 upgrade for an existing database (run 1st)
  m1-profile-migration.sql # experience fields + consent expiry (run 2nd)
  m2-migration.sql      # M1 → M2 upgrade (jobs, publish gate, cancellations)
  m3-migration.sql      # M2 → M3 upgrade (staging, turf, supervisor, actor)
  m4-0-rls-lockdown.sql # RLS on + browser-role grants revoked (run before m4)
  m4-migration.sql      # M3 → M4 upgrade (messaging)
  m4-1-hardening.sql    # review fixes: chat read grants, history guards
  m5-migration.sql      # M4 → M5 upgrade (pay lines, payouts, disputes)
  m5-1-history-lock.sql # append-only triggers on work events, reviews, audit
  m6-migration.sql      # M5 → M6 upgrade (offline sync ids on work events)
  fk-indexes.sql        # indexes on nine foreign keys (safe to re-run)
  c2-consent.sql        # C1 → C2 upgrade (worker sharing, availability, credentials)
  c3-hiring.sql         # C2 → C3 upgrade (hiring pipeline: offers, history)
```

## Demo data

`npm run seed:demo -- --yes` (after `npm run seed`) fills the app for
testers. Run it against a **dedicated demo project** (see **Setting up a
dedicated demo project** below), never the live one: its rows are
append-only and stay. Export that project's `DATABASE_URL` in the shell
first; tsx doesn't read `.env.local`. Without `--yes` it only says where it
would write.

Before it reads or writes anything, `seed:demo` checks where it is pointed
and stops (exit 1, nothing written) when:

- the live Turfcut Supabase project (`txzxtvsfzxfhgfiurufq`) appears in
  `NEXT_PUBLIC_SUPABASE_URL`, `DATABASE_URL`, `DIRECT_URL` or
  `TURFCUT_DEMO_PROJECT_REF`, anywhere in the value. No setting overrides
  this;
- `DATABASE_URL` is any other hosted Supabase database (a `supabase.co`,
  `supabase.com` or `supabase.in` host, the pooler included, or a `?host=`
  naming one) and the run isn't guarded: `TURFCUT_DEMO=1`, and
  `TURFCUT_DEMO_PROJECT_REF` equal to the ref in both
  `NEXT_PUBLIC_SUPABASE_URL` and `DATABASE_URL`. The message says what to
  set. Because the stop comes first, a run with the settings missing can't
  file demo jobs under the wrong place and then refuse to be redone;
- `DATABASE_URL` is unset or can't be read.

A local Postgres (anything that isn't hosted Supabase, such as
`localhost` in development and the acceptance checks) runs as before with
no extra settings. There, jobs outside Denver are filed in Denver unless
the run is guarded. It makes:

- six organizations with their staff and twelve workers, all named "… (demo)".
  Each demo worker holds a self-reported Colorado circulator registration,
  affidavit status, badge and the "Petition basics" and "Canvass basics"
  training, since hiring checks credentials;
- 27 published Colorado jobs across eight cities, all titled "… (demo)" and
  fictional. Denver jobs are filed under the base seed's Denver profile. On
  a guarded demo database (`TURFCUT_DEMO=1` and `TURFCUT_DEMO_PROJECT_REF`
  matching the ref in `NEXT_PUBLIC_SUPABASE_URL` and `DATABASE_URL`), the
  rest go under a statewide CO profile: the database's current usable one,
  or one the demo seed adds with a 14-day expiry and a "DEMO ONLY" label
  (not counsel-approved), settled before any job is created. On an
  unguarded local database those jobs are filed in Denver, and no
  statewide profile is created. They cover local
  measures and civic work, plus a job for each campaign type and
  affiliation (candidate, party committee, issue advocacy; Democratic,
  Republican, Libertarian, Green, other). The candidates have invented
  names and run in districts that don't exist. Between them the campaigns
  disclose every issue, so the feed's filters and workers' own "do not
  match me" answers have something to act on. Four canvass jobs ask for no
  credentials (two of them open to applications);
- about fifty worked and reviewed daytime shifts with pay lines, waiting
  applications, claims and invitations, and a few messages.

Jobs whose campaign takes a party or an issue position hire by invitation
only, so no real worker's issue answers are matched against a demo
campaign. The nonpartisan demo jobs stay open, so testers can apply and
claim. Like any application, one to a demo job carries what the worker
shares with organizations they apply to: their scorecard and the
political-fit answers they chose to share (identity, party, campaign
interests). Nobody signs in as demo staff, so it reaches no one. Never link
a real login to a demo organization (it would see those applicants). If
demo data ever ends up in a project with real workers, close the demo jobs
(SQL below) before they arrive.

Everything goes through the app's own rules (publish gate, hiring, field
day, review, pay), backdated so workers have history. Audit-log entries
carry the date of the load. It runs once: a completion marker naming the
demo organizations is written last, and a run that stopped partway is
reported rather than repeated. Work history, reviews, pay lines and
messages are append-only and stay. To take the demo jobs out of the feed
(by the ids in the marker, not by name, since anyone can name an
organization "… (demo)"):

```sql
UPDATE "Job" SET status = 'CLOSED'
WHERE status = 'PUBLISHED' AND "orgId" IN (
  SELECT (jsonb_array_elements_text(metadata -> 'orgIds'))::uuid
  FROM "AuditEvent" WHERE action = 'demo.seeded');
```

### Setting up a dedicated demo project

Creating the project is the owner's call; nothing here is automated. The
live Supabase project (`txzxtvsfzxfhgfiurufq`) is never the demo project:
`seed:demo` and `seed:demo-accounts` both refuse it by design, by its URL
and anywhere in `DATABASE_URL`, whatever `TURFCUT_DEMO_PROJECT_REF` says.

1. **A second Supabase project.** supabase.com → New project, in the same
   region as the live one (us-east-2, next to the `cle1` functions in
   `vercel.json`). Note its ref, the `<demo-ref>` in
   `https://<demo-ref>.supabase.co`.
2. **The schema.** In the demo project's SQL editor, paste all of
   `prisma/supabase-manual-setup.sql` once. It is for FRESH databases only
   and is what the acceptance checks build from. Then run the newer files
   that say they are safe to run again, in this order, as the acceptance
   runner does: `prisma/m10-admin.sql`, `prisma/m10-verification.sql`,
   `prisma/m10-roles.sql`, `prisma/p1-discovery.sql`,
   `prisma/p2-channels.sql`, `prisma/p2-threads.sql`,
   `prisma/p2-dm-mentions.sql`, `prisma/m10-roles.sql`,
   `prisma/p2-channels.sql` (again, last on purpose), `prisma/pb1-phone-banking.sql`,
   `prisma/p3-sectors.sql`.
   Don't run `npm run db:push` against it (some indexes and triggers exist
   only in the SQL files), and don't run the `m1-`…`m7-` upgrade files: they
   are for databases that predate the snapshot. The setup file creates the
   private `credential-proofs` and `profile-photos` buckets; create the
   private `chat-attachments` bucket by hand, as in **What needs Caden**.
3. **Auth redirect URLs.** Demo project → Authentication → URL
   Configuration: Site URL = the demo site's public address, and add
   `<demo SITE_URL>/auth/confirm` to Redirect URLs (exact, no wildcards).
   Set the email templates as in **What needs Caden**, item 5.
4. **A separate Vercel project or environment for the demo.** Point it at
   the demo project only, with its own values (never copy the live ones):
   `NEXT_PUBLIC_SUPABASE_URL=https://<demo-ref>.supabase.co`, the demo
   project's `NEXT_PUBLIC_SUPABASE_ANON_KEY` and
   `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL` = the demo project's
   transaction pooler (user `postgres.<demo-ref>`, port 6543), `SITE_URL` =
   the demo site's address, `STRIPE_SECRET_KEY` = a Stripe **test** key
   (`sk_test_…`) with its test-mode `STRIPE_WEBHOOK_SECRET`, and
   `TURFCUT_DEMO=1`. Its name and URL are up to the owner; this README
   doesn't assume one. Redeploy after setting them.
5. **Seed it**, from a shell holding only the demo project's values, with
   `NEXT_PUBLIC_SUPABASE_URL`, `TURFCUT_DEMO_PROJECT_REF=<demo-ref>` and
   `TURFCUT_DEMO=1` exported **before** seeding (as in the block below), so
   `seed:demo` runs guarded. On a hosted project it refuses to start
   without them, and writes nothing. Run `npm run seed`,
   `npm run seed:demo -- --yes`, then the demo logins below.

### Demo logins (a dedicated demo project only)

To show the organizer side live (post → hire → schedule → review →
approve pay as a second person → Pay now), run the demo on its **own**
Supabase project and database, never the live one, and give the demo staff
logins there:

```bash
# In the demo project's shell only. Nothing here goes in a committed file.
export DATABASE_URL=…                 # the demo project's database (same project as the URL below)
export NEXT_PUBLIC_SUPABASE_URL=https://<demo-ref>.supabase.co
export TURFCUT_DEMO_PROJECT_REF=<demo-ref>   # must equal the ref in the URL and in DATABASE_URL: "yes, this is the demo project"
export TURFCUT_DEMO=1                 # with the two above, seed:demo runs guarded
npm run seed && npm run seed:demo -- --yes   # if not already done in step 5
npm run seed:demo-accounts -- --plan  # lists every login it would make; writes nothing
export SUPABASE_SERVICE_ROLE_KEY=…    # the demo project's secret key
export DEMO_ACCOUNTS_PASSWORD=…       # 12+ characters, shared by every demo login
npm run seed:demo-accounts -- --yes
```

It adds a finance person to each demo organization, then creates a
confirmed login for each organization's **owner, supervisor and finance
person**, and for the first demo worker. Each login takes the existing demo
profile's id, so nothing is relinked. Emails are
`owner.<organization>@example.com`, `supervisor.…`, `finance.…` and
`worker.<name>@example.com` (a reserved domain, so nothing is delivered;
`DEMO_ACCOUNTS_EMAIL_DOMAIN` changes it). Owners and finance approve pay
and supervisors review the work, so the two-person pay rule can be shown:
review a shift as the supervisor, approve its pay as the owner or finance.

The warning above still holds everywhere else. The script always refuses
the live Turfcut Supabase project (`txzxtvsfzxfhgfiurufq`), by its URL and
anywhere in `DATABASE_URL`. For a hosted Supabase URL it also refuses
unless `DATABASE_URL` is the same project (`db.<ref>.supabase.co`, or user
`postgres.<ref>` on a `*.pooler.supabase.com` host). And it refuses a project that has anyone
the seeds didn't make: a profile in the database or a login in Supabase
Auth that isn't a demo login means real people use it. Re-running it
leaves existing logins alone; the password is never stored.

The "DEMO ONLY" statewide profile expires in about 14 days. On a guarded
demo, `npm run seed:demo -- --yes` extends it by 14 days once it has expired
or has 7 days or fewer left, and leaves the rest of the demo data as it
is. Run before then, it changes nothing.

### Pay now in the demo (Stripe test mode only)

Showing **Pay now** live needs four things. Two staff who can approve pay
(the demo logins above), plus the three below. Use **test-mode** keys only
(`sk_test_…`, in the shell or the demo deployment's env, never in a file).
`seed:demo-accounts` refuses a live key.

1. **Stripe test keys on the demo deployment.** Set `STRIPE_SECRET_KEY` to
   the test secret key, and set `TURFCUT_DEMO=1` (or `true`, `yes` or
   `on`; `0`, `false`, `no` or `off` is off). Any other value counts as on
   for the Stripe guard, so a typo refuses live keys and the server log says
   why payouts are off; the demo seed wants a clear on and refuses a typo.
   With that flag the app itself refuses a live secret key (`sk_live_` or
   `rk_live_`) and live-mode webhook events. A Vercel preview or development deploy
   (`VERCEL_ENV` set and not `production`) also refuses a live secret key;
   local and CI (unset `VERCEL_ENV`) and production are unchanged unless
   the flag is set. Regardless of those flags, the pay path refuses a
   live-key payout or transfer to a seeded demo worker or organization
   (the ids in the `demo.seeded` marker) before any Stripe call. Point a
   test-mode webhook endpoint at `<SITE_URL>/api/stripe/webhook`
   (`transfer.created`, `transfer.reversed`) and set
   `STRIPE_WEBHOOK_SECRET`. Locally, run
   `stripe listen --forward-to localhost:3000/api/stripe/webhook` and use the
   `whsec_…` it prints.
2. **A test Connect account for the demo worker.** Pick one:
   - Sign in as the demo worker (`worker.<name>@example.com`), open
     **Earnings → Set up payouts**, and finish Stripe's Express onboarding
     with Stripe's test values
     ([docs.stripe.com/connect/testing](https://docs.stripe.com/connect/testing)).
     The app links the account itself.
   - Or make a test Express account in the Stripe Dashboard (test mode →
     Connect → Accounts), finish its onboarding, and link it:
     `DEMO_STRIPE_ACCOUNT_ID=acct_… npm run seed:demo-accounts -- --yes`.
     It links only a worker with no account, and never an account another
     worker holds. If the worker already has a different account, the
     script warns and continues; it doesn't replace it.

   Signing in as the worker and opening **Earnings** once, or an
   `account.updated` webhook, is what updates the stored payout status the
   Pay page reads. Until then the worker shows as not yet set up, even if
   the account is ready.
3. **A funded test balance.** Transfers come out of the platform's Stripe
   balance. In test mode, add funds with a test payment on card
   **4000 0000 0000 0077**, which lands in the available balance at once,
   not pending. Use Dashboard → Payments → Create payment, or
   `stripe charges create --amount=100000 --currency=usd --source=tok_bypassPending`
   with the test key. An empty balance makes the transfer fail on screen
   ("Turfcut's Stripe balance is too low…").

Then rehearse: the supervisor reviews a shift, the owner or finance
approves its pay on **Pay**, and **Pay now** sends a test transfer. Send one
the day before and check that the webhook marks it paid. This touches
nothing in organization funding. Pay still comes from the one platform
balance, as it does today.

## S1 scope — campaign pages (the social layer, campaign side)

Campaigns get a public page that works as a recruiting channel, not a town
square. Worker-side features (follows, a home feed, likes, reposts, replies)
are S2, after S1 is approved.

- **Campaign profiles.** An organization runs up to 5 campaigns, each with
  a handle, a name, a bio, an avatar and a header image. Owners and
  publishers edit the profile (`/campaigns/[id]`). A campaign is public at
  `/c/[handle]` only while it's published **and** Turfcut has approved the
  organization. A handle that has been public stays that campaign's address
  for good, so old links and printed codes never lead to someone else.
- **Posts.** Up to 500 characters, shown verbatim with only web links made
  clickable. Owners, publishers and recruiters write them; recruiters change
  only their own posts that aren't talking points. An edit is recorded as a
  new revision (append-only), and a deleted post is hidden but kept on
  record. Posts are ordered by time and nothing else, and each has a public
  permalink (`/c/[handle]/p/[postId]`).
- **Job embeds.** A post can embed one of the organization's published
  jobs. The card shows the job as it is when read (title, place, dates,
  type, gross pay) with an **Apply** button into the existing job page,
  through sign-in for visitors. A closed job reads "no longer hiring".
- **Talking points.** Up to 3 pinned posts (pinned by owners and
  publishers) sit at the top of the campaign page. They also go in the
  brief of every shift on the jobs linked to the campaign, verbatim, with
  when each was written, and the offline brief carries them. Jobs are
  linked from the campaign page.
- **Never inferring politics.** Turfcut never labels, summarizes, scores or
  infers anyone's politics from any of this. Viewing a page records
  nothing. `src/lib/social-isolation.test.ts` fails if matching,
  scorecards, political fit, the job feed or hiring code reaches the social
  layer, directly or through imports. The S1 acceptance check confirms a
  worker's job feed is unchanged by campaign activity.
- **Data.** `CampaignProfile`, `CampaignPost` and the append-only
  `CampaignPostRevision` tables, plus `Job.campaignProfileId`
  (`prisma/s1-social.sql`). Published profiles and live posts are readable
  through the Data API, column by column; writes are server-only.
- **API.** Public: `GET /api/campaigns/:handle`, `/posts?cursor=` and
  `/posts/:id`. Organization: `PUT /api/campaign/:id`,
  `POST /api/campaign/:id/posts`, `PATCH`/`DELETE /api/campaign/posts/:id`
  and `POST /api/campaign/posts/:id/pin`. Posting and campaign changes are
  rate-limited per organization.
- **Acceptance:** `tests/acceptance/s1-social.ts` (`run.sh s1`).

**Decided (Caden, Oct 11: the recommendations stand).**
- An embedded job's card (title, place, dates, pay, the campaign's declared
  affiliation) is visible to anyone who opens the post, signed in or not.
  The job page itself still needs sign-in.
- Pinned posts show both under "Talking points" and in the time-ordered
  list.
- Releasing a squatted draft handle is a manual step for now: delete the
  draft campaign row, which is only possible while it has no posts. A
  handle that was ever public can't be released.
- The legally required disclosures stay their own block, as decided in
  Q10, separate from the talking points. The note to legal before talking
  points reach the field still stands.

## S2 scope — the worker side (follows, feed, likes)

The social layer's worker side: a recruiting channel, not a town square.
Chronological and follows only; nothing here is ever read by matching.

- **Follows.** A worker follows a campaign from its page or from the
  campaign card on a job's page (`Follow` / `Following`), with a per-follow
  switch for notices of new posts. Following is private: a campaign never
  sees who follows it, and there are no follower counts anywhere. Only a
  public campaign (published, organization approved) can be followed;
  unfollowing always works. Visitors are sent to sign in and brought back;
  organization logins see no control.
- **Home feed** (`/feed`, the **Feed** tab). The live posts of the campaigns
  the worker follows and of the campaigns whose jobs hired them (a seat
  held: claimed, active or completed), newest first, 20 a page by a time
  cursor. Each post says why it's there ("Following" or "A campaign you
  work for"). Job embeds render the job card with one-tap **Apply** into
  the existing job page. No ranking, no suggestions, no filtering.
- **Likes.** `Like` / `Liked` on every post a worker sees, private to them.
  The campaign's own page shows a like total per post, never who.
- **Today.** A "Campaigns you're on" strip (the public campaigns of jobs
  the worker is on now) and a link to the feed that says how many posts
  are newer than the last time this device opened it (a cookie on the
  device, not a record).
- **Notices of new posts (S2.4).** A post on a public campaign sends an
  in-app notice to each follower who switched notices on, at most 3 a day
  per campaign (`noticeRecipients`, UTC days), never to a closed account.
  The notice quotes the start of the post in the campaign's words and links
  to it; a deleted post or a campaign gone private takes its notices off the
  list and the bell (it comes back, still unread, if the campaign is made
  public again). Turning notices off or unfollowing stops new ones; ones
  already sent stay. Who was notified is never visible to the campaign.
  The social layer sends, loads and counts these notices itself, so hiring
  code never reads posts (`social-isolation.test.ts`). Migration:
  `prisma/s2-notices.sql` (a notice is about an engagement or a post,
  checked in SQL). Email and push come later.
- **Reposts and replies** are deferred to S3.
- **Never inferring politics, never feeding matching.** Follows and likes
  are never read by matching, scorecards, political fit, the job feed or
  hiring (`src/lib/social-isolation.test.ts`, extended to the new names
  and modules; the acceptance check confirms a worker's job feed and
  scorecard are unchanged by any of it). Who follows or likes is never
  readable through the Data API, by anyone: both tables are server-only
  (`src/lib/migration-grants.test.ts` fails if any migration grants or
  adds a policy on them, or drops the revoke).
- **Data.** `CampaignFollow` and `PostLike` (`prisma/s2-social.sql`):
  append-only, versioned rows. A row is closed once (`revokedAt` /
  `removedAt`) and never otherwise changed or removed; a change opens a
  new row. One open row per worker and campaign (or post), enforced by a
  partial unique index.
- **API** (workers): `GET /api/feed?cursor=`, `GET`/`PUT
  /api/feed/follows/:campaignId` (`{ following, notify? }`). Follow and
  like changes are rate-limited per worker.
- **Acceptance:** `tests/acceptance/s2-social.ts` (`run.sh s2`).

## S3 scope — reach (directory, sharing, link previews)

How a campaign's page gets found and passed on, without a town square.
Still chronological and follows only; still nothing read by matching.

- **Directory** (`/c`, public). Every public campaign, the most recently
  active first (the later of its last post and its publishing), 20 a page
  by a time cursor. Each row: name, handle, a bio excerpt, when it last
  posted, and how many of its jobs are hiring (published and not ended,
  the job feed's own rule).
  A search matches the name or handle the reader typed and nothing else;
  the order never changes. Workers follow from here; the feed's empty
  state and header link to it, and every campaign page links back.
- **Share.** A Share control on every campaign page and every post opens
  the device's own share sheet, or copies the link where there's none.
  Nothing is recorded: sharing is the reader's act, on their device.
- **Link previews.** Campaign pages and post permalinks carry Open Graph
  and Twitter card tags: the campaign's own name, handle, bio or post
  text (excerpted) and its own header or avatar image; Turfcut adds only
  its name as the site. Absolute links need `SITE_URL`; without it the
  tags carry no URL rather than a wrong one.
- **Reposts and replies: not built, on purpose.** Workers have no public
  surface on Turfcut, by design, and a worker's public reply or repost on
  a political campaign's post would be political speech attached to
  their identity, readable by every organization that might hire them.
  That cuts against "never inferring politics" even if the code never
  reads it. Sharing gives reach without that cost. If a way for workers
  to ask a campaign something is wanted, it should be private (a message
  to the campaign's recruiter), which is a data-model change to decide
  on separately.
- **API.** Public: `GET /api/campaigns?q=&cursor=`.
- **Acceptance:** `tests/acceptance/s3-reach.ts` (`run.sh s3`).

## S4 scope — the briefing kit (supporting facts, scripts, questions, guides)

What a worker reads before they knock, in the campaign's own words.

- **Supporting facts.** Each talking point (a pinned post) carries up to 5
  short facts, each with an optional source link. On the campaign page
  and in every shift brief a talking point folds its facts under it; a tap
  opens them. Managers (owners and publishers) write them under the
  talking point on `/campaigns/[id]`.
- **Scripts, common questions, guides.** A campaign keeps up to 20 of
  these, each with a title and text (up to 8,000 characters, links made
  clickable) and an audience: **workers** (the people on its jobs and
  their field staff, in the shift brief only) or **anyone** (the campaign
  page too, under "From the campaign"). Grouped by kind, folded under
  their titles. The shift brief carries all of them, so the offline brief
  does too (a phone keeps the copy it saved until it's next online, so an
  edit or a removal reaches the field with the next reload).
- **Verbatim, always.** Turfcut shows what the campaign wrote and adds
  nothing: no summary, no fact-checking, no label. Every write is on the
  audit record; removing a fact or a resource hides it and keeps the row.
- **Data.** `TalkingPointFact` and `CampaignResource`
  (`prisma/s4-briefing.sql`). Facts of live talking points on public
  campaigns, and resources marked for anyone, are readable through the
  Data API column by column (never who wrote them); resources for workers
  are server-only. Nothing here is read by matching
  (`src/lib/social-isolation.test.ts` covers the new names).
- **API.** `GET /api/campaigns/:handle` now carries each talking point's
  `facts` and the campaign's public `resources`.
- **Acceptance:** `tests/acceptance/s4-kit.ts` (`run.sh s4`).

## M0 scope (done)

Next.js + TS scaffold, Supabase wiring, Prisma schema for all core tables,
worker/company auth with role skeleton, seed script, CI, smoke tests.
No M1 features (no profile builder, no scorecard UI, no job posting UI).

## M1 scope

Worker profile builder (spec p.9 experience records with verification
levels; self-reported records shown but excluded from verified totals;
reference contacts never shown to employers), political-fit preferences flow
(visibility → identity → party → issues → boundaries → review & consent, with
per-answer sharing and a worker-chosen expiry; every change is a new consent
version, and expired or outdated consent shares nothing until reconfirmed), company view showing
only worker-authorized signals, and a scorecard derived from work events
(`GET /api/workers/:workerId/scorecard`). Since C2 it returns the shared
view: the worker gets everything; an organization gets only the groups the
worker shares with it (`shared`), with a withheld group as `null` and, without
hours and history, no counts behind a rate and no period or state filtering.

Scorecard formulas follow spec p.10. Averages use verified shifts only
(checked in, checked out, closeout approved) and are segmented by work type;
`?period=lifetime|12m|90d&workType=PETITION|CANVASS&state=CO` filters them.
Hand-computed values for the seeded petition shift (4h on shift, 30 min
paused, closeout approved):

| Metric | Formula | Seed | Value |
| --- | --- | --- | --- |
| Doors per active hour | verified doors ÷ verified active field hours | 40 / 3.5 | 11.43 |
| Doors per completed shift | verified doors ÷ completed door shifts | 40 / 1 | 40 |
| Contact rate | contacts ÷ doors attempted | 18 / 40 | 45% |
| Signatures per active hour | submitted ÷ verified petition hours | 22 / 3.5 | 6.29 |
| Acceptance rate | accepted ÷ reviewed | 20 / 22 | 90.9% |
| Show rate | started accepted shifts ÷ accepted shifts not cancelled | 1 / 1 | 100% |

## M2 scope

Jobs and hiring, built on the M1 profile.

- **Job builder** (owners, recruiters): type, dates, place, pay, headcount,
  hiring modes, requirements, campaign disclosure (type, affiliation, name,
  message, public issue positions, ballot-measure IDs), who handles
  emergencies / disputes / lost materials, and the cancellation-notice window.
  Saves a draft; drafts stay editable until published.
- **Publish gate — jurisdiction hard stop.** Publishing re-checks everything
  under a per-job lock and lists every blocking reason: org not approved,
  contractor terms unsigned, classification review missing, a jurisdiction
  profile that is unknown / unapproved / superseded / not yet effective /
  expired, a pay method its rules don't allow (per-unit needs explicit
  approval), or missing disclosure / contacts / hiring mode. Both blocked and
  successful attempts are audited.
- **Worker feed** (`/jobs`): published jobs, soonest first, with filters. Not
  ranked. Jobs a worker's own "do not match me" answers exclude are listed
  separately with the reason; nothing else hides a job.
- **Job card**: who you work for, what you're paid (gross), what counts as
  payable, credentials needed, who handles problems — plus the disclosure.
  Credentials are what the organization asks for plus, on petition jobs
  only, the jurisdiction's circulator rules (registration, badge,
  affidavit). The feed's "No credentials" filter uses the same list.
- **Apply / invite / claim / accept.** Workers apply or claim; orgs invite;
  orgs answer applications with an offer (C3) and workers accept offers and
  invitations. Applying, claiming and accepting an invitation or offer
  check the job's credentials, with "We provide training" waiving only a
  badge or training (see C3 scope). Headcount is enforced under a lock, so simultaneous claims
  can't overfill a job.
- **Hiring snapshot.** Each engagement freezes what the org could see at that
  moment — scorecard summary and authorized fit signals only, with consent
  version and time. Issue overlap compares the worker's shared answers with
  the job's disclosed positions. An invitation shows fit answers only if
  the worker already applied to, claimed or accepted one of the org's jobs;
  an invitation alone (even a second one) is never a relationship. Nor is
  an engagement the worker withdrew or declined, or one the org closed as
  not selected (C3): the relationship lasts while one is open or worked.
- **Late cancellations.** A worker `SHIFT_CANCELLED` inside the job's notice
  window counts as a no-show; timely and organization cancellations don't.
  A shift scheduled with less notice than the window can be cancelled
  without penalty until it starts (or until an hour after it was
  scheduled, if that's later). Once a shift has ended nobody can cancel
  it: an unstarted shift is a no-show from its end (not its start).

API: `GET/POST /api/jobs`, `POST /api/jobs/:id/publish`,
`GET/POST /api/jobs/:id/applications`, `POST /api/jobs/:id/claims`,
`POST /api/jobs/:id/invitations` `{ workerId }`,
`POST /api/engagements/:id/accept` (a worker accepts an invitation or an
offer; an org calling it on an application sends an offer). Review, not
selected and withdraw are in the app only for now.

## M3 scope — field day

The petition field loop, from schedule to supervisor review (spec p.13).

- **Scheduling** (owners, recruiters, supervisors): shifts for hired workers,
  with a staging location, a supervisor and a **turf map** — draw the turf
  and drop the staging point on an OpenStreetMap map (Leaflet). Refused while
  the job's jurisdiction profile is frozen, and if the worker already has an
  overlapping shift on *any* campaign (checked under a per-worker lock).
- **Worker field day** (`/shifts/:id`): check in (from an hour before),
  breaks, logging signatures (or doors and contacts for canvass work),
  returning packets, check-out, cancellation with a reason. A five-step
  timeline mirrors the mockup; the turf map and "who handles problems" are on
  the same screen. **My shifts** lists every campaign in one calendar.
- **Check-in location**: the phone's position is compared with the staging
  point once and discarded. Only "at staging: yes/no" and a distance band
  (under 250 m / 250 m–1 km / over 1 km) are stored. Declining location still
  checks in, marked "location not checked". Nothing is tracked during a shift.
- **Chain of custody**: supervisors hand out packets by ID; a packet can't be
  out on two shifts at once (per-job lock). Workers return packets with sheet
  and signature counts and can't check out holding one. Signed sheets are
  never photographed or uploaded — custody is metadata only.
- **Review**: batch count (accepted + rejected = reviewed), then approve or
  not approve with a reason the worker sees. Reviews append validations; a
  later one supersedes an earlier one. An approved shift becomes a verified
  shift in the scorecard.
- **Ops home** for organizers: shifts in the field today, checked in,
  signatures submitted, and a "needs attention" list (late check-ins, shifts
  awaiting review).
- Every event records who made it (worker or organization).

Map tiles load from tile.openstreetmap.org, which sees the viewer's IP and
the area viewed. Fine for the pilot; switch to a hosted tile provider before
public launch (OSM's tile policy).

API: `GET/POST /api/shifts`, `POST /api/shifts/:id/check-in` `{ location? }`
(the device's own staging check — the server refuses coordinates),
`POST /api/shifts/:id/events` `{ kind, … }`,
`POST /api/shifts/:id/closeout` `{ status, reason? }`.

## M6 scope — offline field day

- **Field actions work with no signal.** Check-in, breaks, logging
  signatures/doors/contacts, packet returns and check-out are saved on the
  phone first with the time they happened, then sent in order when there's
  signal (on load, when signal returns, when the app comes back to the
  front, and every 20 seconds), up to 50 per request. Today and My shifts
  send every shift's waiting entries. The controls update right away and
  stay updated until the page shows what synced; a badge says what's
  waiting or couldn't be saved, with the reason. Only the server refusing
  an entry marks it "couldn't be saved"; no signal, a signed-out session or
  server trouble leave it waiting.
- **Times are checked on sync.** Phone clocks are corrected (server now −
  phone now). The server refuses future times and anything held offline
  more than 24 hours (a supervisor enters those) and keeps the phone's
  order. A synced action never lands before the worker's own field events
  already on the shift (it goes after the latest check-in, break, count,
  packet return or check-out) and is judged against the whole shift, so a
  phone clock can't rewrite recorded time. Other people's events — a
  packet handed out, a map pin — don't move it; a packet return goes after
  that packet was handed out. Once a supervisor has reviewed the shift,
  nothing more syncs into it. An action
  re-sent after a dropped connection is saved once (`clientId`).
  Supervisors see "recorded offline, synced HH:MM" in the activity log, and
  a note before approving when any entry came in late from the phone.
  The phone's own checks use the server's clock (learned at each sync).
- **Check-in location stays on the phone.** The phone compares its position
  with the staging point; only "at staging: yes/no" and a distance band are
  sent. No server endpoint accepts a position.
- **Offline brief.** A service worker (`public/sw.js`, no library, production
  builds only) saves Today, My shifts and the shift pages for today and the
  next two days — with the scripts they need — so they open in a dead zone.
  Pages are network-first, falling back to the saved copy on no signal, a
  server error or an 8-second wait; copies are kept for one worker and
  72 hours at most, and only for pages on that list. API calls and server
  actions are never cached. Saved pages are deleted when another worker's
  list arrives, on the sign-in pages and when a field page redirects
  anywhere (signed out, or someone else's session). These pages keep no
  loading screen, so the server's real redirect, 404 and 500 reach the
  service worker.
  Sign-out warns about this worker's unsynced entries and clears the queue
  and saved pages. (Another worker's unsynced entries stay on the phone
  until they sign in again.)
- **Still needs a connection:** cancelling a shift, turf pins, messages,
  disputes, pay. A packet a supervisor hands out shows on the worker's
  phone once it has signal (until then it can't be returned offline).
  Entries synced into a shift the organization cancelled in the meantime,
  or one a supervisor already reviewed, are refused with that reason — a
  supervisor enters the work instead.

## Deploying to Vercel — database connections

Serverless functions each open their own database connections, so the
running app must go through Supabase's connection pooler; the direct
connection is only for schema changes.

| Env var | Where | Value (Supabase → Project → Connect) |
|---|---|---|
| `DATABASE_URL` | Vercel (Production and Preview) | **Transaction pooler**, port **6543**: `postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres` |
| `DIRECT_URL` | Your machine / CI only, when running `npm run db:push` or one-off scripts | **Direct connection**, port **5432**: `postgresql://postgres:<password>@db.<ref>.supabase.co:5432/postgres` |

- The app adds `pgbouncer=true` (Prisma can't use prepared statements on the
  transaction pooler) and `connection_limit=3` to a 6543 URL that doesn't
  set them, and logs a warning on Vercel if `DATABASE_URL` isn't port 6543.
- A pasted value is tidied first: spaces and line breaks, wrapping quotes, a
  `DATABASE_URL=` prefix and a phone's capital `P` in `postgresql://` are
  undone. One that still doesn't start with `postgresql://` (or
  `postgres://`) makes sign-in
  name `DATABASE_URL`; a pooler user without the project ref
  (`postgres` instead of `postgres.<ref>`) is warned about. Warnings describe
  the URL's shape, never its password.
- Sessions are refreshed by the proxy with `getClaims()`, which checks the
  token locally when the project signs with an asymmetric key (Supabase →
  JWT Keys; this project uses ES256). On a legacy symmetric key every
  request and tab prefetch costs a call to Supabase Auth instead.
- Everything the app does in a database transaction (advisory locks,
  interactive transactions) is transaction-scoped, so it works through the
  pooler.
- SQL migration files (`prisma/*.sql`) are pasted into the Supabase SQL
  editor and need neither URL.
- `DIRECT_URL` isn't needed on Vercel. The build runs `prisma generate`
  (so a cached install never ships a stale client), and that reads neither
  URL. `db:push` connects through `DIRECT_URL`, and `prisma validate` fails
  if it's unset (any placeholder satisfies it, as in CI).

## Infra — error reporting and rate limits

- **Sentry** (optional): set `SENTRY_DSN` (server) and `NEXT_PUBLIC_SENTRY_DSN`
  (browser) in `.env.local`. Without them nothing is initialised and the app
  runs exactly as before. Only errors and stacks are sent: collection of
  IPs, cookies, headers, bodies and query strings is switched off and a
  final scrub drops anything left (`src/instrumentation.ts`).
  `src/app/global-error.tsx` reports a crashed page and offers a reload.
- **Rate limits** (`lib/rate-limit.ts`): password sign-in 10 per 10 minutes
  per connection and 20 per address from anywhere; sign-in links 5 per 10
  minutes and sign-up 5 per hour per connection; offline sync 60 batches a
  minute per worker (the phone treats a 429 as "retry later"). No header
  is trusted for the client's address until the deployment names one:
  `CLIENT_IP_HEADER` (a header the platform sets itself, e.g.
  `x-vercel-forwarded-for`, `cf-connecting-ip`, `fly-client-ip`) or
  `TRUSTED_PROXY_HOPS` (behind your own proxy, so `x-forwarded-for` is read
  from the trusted end). With neither set the per-connection limits are
  skipped rather than shared by everyone; the per-email and per-worker
  limits still apply (on Vercel a warning is logged until one is set:
  `CLIENT_IP_HEADER=x-vercel-forwarded-for`). Counts live in Postgres
  (`RateLimitCounter`, created by `prisma/rate-limit.sql`), one row per key
  per window, so every serverless instance shares them. Each request is a
  single atomic upsert (no lock, no transaction), read as a sliding window
  by weighting the previous window's count. If the database is unreachable
  the request goes through (an outage mustn't lock everyone out); any
  other failure, such as the table missing, refuses sign-in, sign-up and
  invites rather than silently lifting the limits. Offline sync always goes
  through. Run `prisma/rate-limit.sql` before deploying this. Member
  invites are capped at 20 emails per organization per day the same way.

## P1 — motion and polish

The plan (approved Oct 23): the app feels finished on a phone in the field.
Motion explains, never decorates; everything respects "Less motion"; nothing
here is a ranking input. Eight slices, no new dependency.

### P1.1 — the motion foundation (done)

- **One set of tokens.** Every duration and curve in `app/globals.css` comes
  from the Motion block (`--dur-fast` 120 ms, `--dur-base` 220, `--dur-page`
  320, `--dur-slow` 360, `--dur-lag` 90; four easings; one `--spring`, a
  damped spring sampled for CSS `linear()` by `springCurve()` in
  `src/lib/motion.ts`). Tailwind's `transition` utility runs on them too.
  `src/lib/motion.test.ts` refuses a raw duration or curve anywhere else in
  the stylesheet, refuses Tailwind `duration-`/`delay-`/`animate-` classes
  and inline `transitionDuration` styles in components, and holds the
  script-side mirror (`DURATION`) to the same numbers, so a new animation
  has to read the tokens from CSS (not Tailwind classes or inline styles).
- **One switch.** Motion is reduced when the phone asks for it
  (`prefers-reduced-motion`) or when the person chooses **Less motion** in
  Display settings (saved on the device as `<html data-motion="reduce">`,
  applied by the inline script before first paint). Under either, every
  token is zero, every animation and transition ends at once, pages swap
  instead of sliding, the tab bar doesn't tuck, and nothing presses. Later
  slices add the counts and rings that jump to their value here. Script
  reads the same switch through `motionReduced()` / `duration()`.
- **A haptic vocabulary.** `haptic("tap" | "success" | "warning")`: a tick,
  a tick with a beat and a firmer tick, two longer pulses. Still Android
  only (the Vibration API), still off with the existing setting.

### P1.2 — buttons and empty states (done)

- **Buttons that morph.** `ActionButton` and `PendingButton` (55 call sites)
  show three faces stacked in one grid cell (`components/ButtonFaces.tsx`):
  the label, a spinner with the pending label while the action runs, and a
  drawn check for a moment once it lands. The button never changes width;
  the faces cross-fade on the motion tokens and simply swap under Less
  motion. While working the button is `aria-busy` and a polite status says
  the pending label; the result is still announced by the form's own message.
  A landed action gives the success haptic, a refused one the warning.
  Forms with hand-written submit buttons keep their text swap until they are
  next touched.
- **Branded empty states.** Eight line drawings (`components/EmptyState.tsx`:
  jobs, shifts, messages, earnings, applicants, campaigns, notices, offline)
  in the theme's lime, ink and muted tokens, decorative to screen readers.
  They head the empty Work feed and jobs list, My shifts, Messages,
  Earnings, the Feed, Notifications, the campaign directory, a job's
  applicants, and the offline brief's "No signal" page.

### P1.3 — skeletons (done)

- **Every route shows its own layout while it loads.** `PageSkeleton` has
  seven shapes, each mirroring a layout: `home` (Today-style hero, figures,
  list), `cards` (filters and cards), `table` (Hiring's tables), `detail`
  (one record), `form`, `thread` (a conversation or dispute) and `list`.
  Each page's `loading.tsx` names its shape, its page width and what a
  screen reader hears ("Loading applicants"). The pulse is on the motion
  tokens and stops under Less motion.
- **Except where a real status code matters.** Today, My shifts and
  everything under them, and the root above them, have no loading screen:
  the offline brief needs their real status codes (see
  `field-routes-status.test.ts`). The public campaign pages (the directory,
  each campaign and its posts) don't either: campaigns share those links, and
  a deleted one must be a real 404 to link checkers and monitors. A loading
  screen wraps everything below it, so the test checks each exempt page's
  parent folders too.
- **Matched to the page.** Width and spacing follow the page's own container
  (2xl to 5xl, centred for sign-in). The staff console's skeletons sit inside
  its frame with no second heading. Work shows workers the card feed and
  organizations the jobs table. Inboxes and member lists show a face per row.
- **A new page can't ship without one.** `src/app/route-skeletons.test.ts`
  fails any page outside the field routes that has no `loading.tsx`
  rendering a known shape.
- Elsewhere, a page that calls not-found behind a loading screen answers
  200 with a `noindex` tag rather than a 404. Those pages are all signed-in,
  so nothing depends on the status. On a first visit the skeleton appears
  once the root layout has read the session; on navigation it is immediate.

### P1.4 — field-worker moments (done)

- **Check-in is a moment.** A tick at the tap, and the success haptic once
  the server has recorded it (S1: never before). The shift page's ring then starts filling with the
  share of the scheduled time worked, and moves on with each tick.
- **Counts count up by the change.** The shift's signatures, doors and
  contacts, and the pay estimate, step from the old value to the new in
  whole numbers. They never jump and never show a number that wasn't real
  at either end. Screen readers hear only the settled value.
- **One connection pill.** It always sits on the field-day card: online,
  sending, saved on this phone (not sent yet), only on this page, no signal,
  can't connect or not recorded ("Nothing waiting to send" when nothing is
  waiting; S1 retired "All saved"). Its colour follows the state
  and its words slide in.
- **Rings on rates.** Show rate, contact rate and signature acceptance on
  the scorecard fill from the value this phone last saw. Each keeps its own
  formula and evidence, and there is still no overall score.
- **Paid, plainly.** A pay line this phone last saw approved or sending
  morphs once to paid, from its old colour with a check drawn in. A first
  look, a reload or another device shows just "Paid". No confetti.
- Every moment runs on the motion tokens and settles at once under Less
  motion. What a phone "last saw" lives in its own storage
  (`turfcut-seen:*`); without storage the moment simply doesn't play. Pay
  lines drop their key once paid, voided or nothing due. Scorecard rings
  remember only on the worker's own profile; organization views draw them
  plainly.

### P1.5 — Sunlight mode (done)

- **A third theme for outdoors.** Display settings has Match my phone,
  Light, Dark and Sunlight. The field-day screen has a Sunlight switch that
  goes back to whatever was chosen before.
- **How it looks:** black text on white, near-black 2px edges, heavier
  icons, body text a weight up. There are no shadows and nothing is
  see-through. A disabled button turns grey with a dashed edge instead of
  fading. It is built on the light theme and never carries `.dark`.
- **Checked pairing by pairing.** Sunlight runs every contrast check the
  other themes pass, then a higher bar: body text at least 18:1, secondary
  15:1, edges 7:1, links and status 7:1 (`design-tokens.test.ts`). The saved
  choice is applied before first paint like the others.
- Larger text stays its own setting. The Sunlight hint suggests pairing it
  with Large.

### P1.6 — discovery (done)

- **A card grows into its page.** Tapping a job on the Work feed names that
  card's title and pay for the view transition, and the job page names its
  heading and pay the same way, so they travel into place while the page
  slides in. Only the tapped card is named, so a long feed snapshots one.
- **Spring bottom sheets.** `components/Sheet.tsx` is a native modal dialog
  that springs up from the bottom edge (centred on wide screens), with a
  lime handle to drag it down and away; a short drag springs it back. The
  feed's More filters and a job's "What changed" open in one.
- **Swipe to save, swipe to hide.** On the feed, right saves a job and left
  hides it; the card follows the finger over a lime Save or a stone Hide
  underlay and commits past a third of its width or on a flick. The same
  two actions are buttons under every card. "Saved" is a quick filter;
  hidden jobs are listed on request with Unhide.
- **Private, never a rank.** `SavedJob` and `DismissedJob`
  (`prisma/p1-discovery.sql`: append-only, server-only, no grants, no
  policies) are the worker's own. `job-marks-isolation.test.ts` holds
  matching, scorecards, political fit, the feed's data layer, hiring and
  every organization view away from them, and the feed says so in words.
  The feed's order is the job's; a mark changes which cards show, never
  where. The acceptance script (`run.sh p1`) checks the rules on a real
  database.

### P1.7 — organizer views (done)

- **Figures that tick.** The Desk's "In the field today" hero and the field
  page's totals and group lines poll `GET /api/field/summary` every 10
  seconds while the tab is visible (`components/staff/FieldLive.tsx`) and
  count from the shown value to the new one. The summary is counts only:
  no shift ids, names or positions (`lib/field-live.ts`, with a test that
  the wire body names nobody). When any shift's state changes, the page
  also re-renders on the server, so the names and badges under the figures
  catch up.
- **Coverage map.** `components/staff/CoverageMap.tsx` draws every turf
  given to a shift in the window and fills it by the share of its shifts
  on the ground (checked in, not out), emptying as they check out. Turfs
  only, never pins (decision 3).
- **Charts build on load.** The week-ahead table's Scheduled column draws
  a bar of seats filled that grows from the left (`bar` on a table cell),
  and the hero's ring fills to the checked-in share. All of it reads the
  motion tokens and stops under "Less motion".

### P1.8 — pull to refresh, performance pass, screenshots (done)

- **Pull to refresh, installed app only.** From the home screen there is no
  reload button, so with the page at the top a downward drag brings a ring
  out from under the header (`components/PullToRefresh.tsx`, rules in
  `lib/pull.ts`). It fills as the finger travels, taps once at the
  threshold, and letting go re-renders the page on the server while it
  spins; short of the threshold it springs back. Touch only. In a browser
  tab nothing is mounted. In standalone mode the page's overscroll is
  contained, so the browser's own pull-to-refresh stays out of the way.
- **Performance pass.** Every piece of motion added in P1 moves only
  `translate`, `opacity`, `scale`, `rotate`, SVG dash offsets or a fill
  width (compositor- or paint-cheap; nothing animates layout). The swipe
  and the sheet write the drag straight to the element instead of
  re-rendering on every finger move. Count-ups run for one slow duration
  and stop; the field summary polls every 10 s and only while visible; the
  coverage map restyles existing polygons rather than redrawing. All of it
  stops under "Less motion" and the OS setting.
- **Screenshots** of Today, Work, a shift, the Desk and the field page in
  light, dark and Sunlight were made for the milestone review (local
  fixture data; see the P1 session).

## C2 scope — workers decide what each organization sees

- **Who sees what** (Profile): each part of the profile — output rates,
  quality, reliability, hours and history, availability, credentials — is
  shared with organizations the worker applied to or accepted an invite
  from, any organization Turfcut approved, or nobody. No saved choice = the
  first, which is what organizations saw before C2. Findability is off by
  default and uses only a typed city or ZIP and a radius, never GPS.
- **One shared view**: the organization's worker page (and the worker's
  preview of it) is built by `orgProfileView` (`src/lib/org-profile.ts`);
  lists, hiring snapshots and the API read through `shareScorecard`,
  `loadOrgScorecard` and `loadOrgAvailabilities`, which apply the same
  rules (an unapproved organization gets no part and no political fit). A
  withheld part shows "not shared", never a zero; experience records count
  as hours and history; without hours and history a shared rate shows its
  rounded value and formula only, and period/state filters are ignored.
  Narrowing applies at once; hiring snapshots freeze only what was shared
  then.
- **Availability** (usual week, dates that differ, a note) and the
  **credentials wallet** (self-reported; only a number's last four
  characters are kept) are append-only and versioned.
- **See what organizations see** is the organization's own worker page
  (one function, `orgProfileView`, and one component) drawn for each kind
  of viewer, with the name and experience whenever that viewer would get
  them. A short first-run setup is offered on Today, with a reminder on
  Profile until the worker confirms their choices under the current
  sharing wording; a new wording (`SHARING_TEXT_VERSION`) asks again. Done
  confirms the version and the wording it showed: it's refused if a newer
  save landed meanwhile (unless those same choices are already confirmed,
  as after a double press) or if the wording changed since the steps
  began (they start again). Who sees what refuses a save across a wording
  change the same way.
- Database: `prisma/c2-consent.sql` (three append-only, server-only tables
  with checks that refuse self-verification, foreign proof paths and
  carried-forward verification). Acceptance: `tests/acceptance/c2-consent.ts`.


### Credential proof photos — decided for C3 (owner, 2026-10-09)

Built in C3.6b (see the C3 scope below). Approved as recommended by review:

- A photo is evidence a person checks, never proof by itself: it doesn't
  change the verification level, and organizations get no "proof on file"
  marker. Verification records how it was checked.
- Phase 1 takes one document: Colorado's Secretary of State circulator
  training certificate (the hiring entity uploads it to register the
  circulator). Never notary or affidavit papers, IDs, signatures or
  petition sheets; nothing under "Other".
- Private by default. Only an organization that hired the worker (claimed
  or active), only its owner and compliance members, only photos the
  worker chose to share, and only while credentials are shared with it.
  Every view and download is audited and shown to the worker.
- Server-side: JPEG/PNG only, size and pixel caps, re-encoded with `sharp`
  (new dependency, approved) so location and camera metadata are gone;
  encrypted with a separate key; private bucket, streamed through a
  signed-in route, never a public or signed link.
- Deleted when the credential is removed, the account closes, or the
  Colorado registration it supports lapses (one year after the training
  date); daily purge and a written disposal policy. Included in the data export.
- Schema (approved): a `CredentialProof` table with its own deletion rows,
  and `verificationMethod` on verified credentials; `proofPath` stays
  unused.
- Counsel reviews the Colorado rule profile and document handling before
  the pilot.

## C4 scope — job launch and tools (in progress)

- **Job builder (C4.1)**: `/jobs/new` and a draft's edit page are six
  steps over one form: the work, when and where, pay and hiring,
  requirements and contacts, campaign disclosure, review. Next checks only
  that step's fields with the same validator the server runs
  (`validateJob`), the review lists everything entered with a way back to
  each step, and a problem the server finds sends the builder back to its
  step. Nothing is saved until the last step; publishing stays a separate,
  gated step on the job page. `src/lib/job-builder.ts` names the steps and
  their fields; a test keeps every validator error assigned to a step.
- **Launch mode and staging points (C4.2)**: step 2 asks how each day
  starts. *Staged*: workers report to one of the job's staging points (a
  name, an address for the brief, a spot tapped on the map, and a check-in
  radius of 50–2000 m, 250 m by default); scheduling a shift picks one of
  them (or places another on the map), and check-in compares the phone's
  position with that point within its radius, keeping only yes/no and a
  band. *Self-launch*: workers start from wherever they are, and check-in
  records the time only. Stored on `Job.launch` (`prisma/c4-launch.sql`),
  read tolerantly (`src/lib/job-launch.ts`). A staged job with no point
  can't publish; a job that says nothing about its launch (one from before
  C4, or made through the API without it) stays as it was, with staging set
  per shift, until the builder saves it (the builder always picks a mode).
  A self-launch job refuses a staging point on its shifts. The phone's
  check-in band names the point's radius, and the server confirms it is the
  shift's own. The job card tells workers how the day starts. Acceptance:
  `tests/acceptance/c4-launch.ts`.
- **Editing a live job (C4.3)**: a published or paused job can be edited
  from its page (the same six-step builder). The job has to stay
  publishable, so an edit that would fail a check is refused. Every change
  is recorded as an append-only `JobChange` (what changed, before and
  after, who, when; `prisma/c4-launch.sql`), listed on the job page for the
  organization, and everyone on the job (applied, invited, offered, hired)
  gets a `JOB_CHANGED` notice. A change to pay, dates, location,
  requirements, the campaign, the cancellation notice, the type of work,
  the rule profile or how the day starts is *material*: for 24 hours
  (`RELEASE_HOURS`) workers hired before it may leave the job from its
  page, their upcoming shifts cancelled as excused (the scorecard never
  counts them as no-shows), the engagement withdrawn with a history line
  that says why (ending is final for that job, as for any withdrawal). A
  worker hired after the change agreed to the new terms and isn't offered
  the release, and a worker mid-shift checks out before leaving. Workers
  on the job see when and what parts changed (never before/after values or
  the staff member's name); the organization sees the full record, kept
  after the job closes. A released worker's past verified work stays on
  their scorecard. A worker's own do-not-match answers hide the notice
  while an invitation stands, as they hide the invitation (rule 4), and a
  lapsed invitation or offer isn't told. A job from before C4 (no launch
  stored) keeps that until the builder picks self-launch or adds a point:
  the builder's default, staged with no points, means "as it was" for it.
  Decisions for Caden: title, description, headcount, hiring modes, the
  canvassing app, contacts and ballot-measure ids are recorded and
  announced but don't open the release; and while the organization isn't
  approved (or its terms are unsigned) no edit saves, even a typo fix,
  since a live job has to pass the publishing checks (rule 6). Say if
  either should change.
- **Canvassing-app handoff (C4.4)**: step 4 of the builder names the app
  the job's canvassing runs in (MiniVAN, PDI or Ecanvasser), the list or
  turf to open in it, and a line of instructions; stored on `Job.tools`
  (`src/lib/job-tools.ts`, read tolerantly, never invented). The job card
  and the shift brief show it. At the end of a canvass shift — on shift or
  after checking out, until the shift is reviewed — the worker copies the
  app's shift totals (doors, contacts) into the field-day page; each entry
  is an `APP_COUNTS` event naming the app, and the newest replaces what
  was logged by hand for that shift, on the page, in the supervisor's view
  and on the scorecard (the hand-logged events stay in the record). The
  server takes totals only for the job's own app, like the check-in radius.
  Turfcut doesn't connect to the apps: nothing leaves or enters them.
- **Packets kept between shifts (C4.5)**: on a petition shift a worker can
  keep a packet for their next shift on the same job instead of returning
  it (`PACKET_HELD`, one event per packet, from the field-day page, offline
  too). A kept packet isn't out on that shift — the worker checks out and
  the supervisor reviews as usual — and it's still in the worker's hands:
  at their next check-in on the job it comes back out automatically, as a
  `PACKET_PICKUP` in the worker's name that says which shift it was carried
  from, with the same sheet count, under the job's packet lock. A kept
  packet can still be returned on the same shift (that undoes a mis-tap);
  the phone asks before keeping. If the worker handed it to a colleague
  meanwhile and their supervisor recorded that pickup (the record says
  whose kept packet it was), it isn't carried, and the holding shift says
  so. The shift page shows kept packets on the progress line and the hero;
  the field board counts them as "kept by workers", apart from "out".
  Signatures logged on the holding shift sit on sheets returned on a later
  shift, so they're counted (and paid per signature) in that later shift's
  batch count; the reviewer is told on the holding shift. Decisions for
  Caden: whether per-signature pay for a kept packet that's never returned
  (the worker has no further shift) should be settled some other way than
  a supervisor's pickup on another shift; and whether a supervisor should
  need the worker's confirmation to take a kept packet over, rather than
  the record alone.
- **Correcting app totals (C4.4)**: a supervisor can correct the app's
  doors and contacts like any counted entry, each correction a signed
  event with a reason the worker sees.

## C3 scope — the hiring hub

- **Credentials before hiring (demo audit, Nov 2026)**: applying to,
  instantly claiming, and accepting a job (an invitation or an offer) check
  the worker's credentials on the server (`src/lib/job-credentials.ts`). A
  job that needs a circulator registration, an affidavit status, a badge
  or a training course (asked for by the organization, or by the
  jurisdiction's circulator rules on petition jobs) refuses a worker whose
  current wallet doesn't hold it, and says which one to add on Profile →
  Credentials. Self-reported credentials count, expired ones don't, and a
  registration or affidavit status for another state doesn't. A badge is
  an "Other" (or training) credential named exactly "Badge", "Circulator
  badge" or "Paid circulator badge" (any case, extra spaces ignored), so
  "No badge yet" doesn't count. Training is a "Training completed"
  credential named for the job's course (same matching); no new
  credential kind. Every check runs again under the locks, against the
  job and wallet as they are then, so a credential removed (or a setting
  changed) meanwhile can't slip through. Sending an invitation isn't
  checked; accepting it is.
- **"We provide training" (owner decision, Nov 16 2026)**: an
  organization can tick this on a job (`Job.providesTraining`, default
  off; `prisma/c3-provides-training.sql`). When it's on, a missing required
  training course or badge doesn't block apply, claim or accept on that
  job. A required circulator registration or affidavit status is always
  enforced, whatever the setting. When it's off, every required credential
  is enforced. The job page tells workers when it's on. Turning it off
  later doesn't touch anyone already hired: the setting only governs new
  applies, claims and accepts (an offer or invitation still waiting is
  checked when the worker accepts). Scheduling and check-in aren't
  re-checked.
- **Pipeline (C3.1)**: an organization can mark an application *in review*
  (the worker sees "In review"), send an *offer*, or mark it *not selected*
  with a reason code from a fixed list and an optional note the worker
  reads; there are no private notes about workers. Nothing starts until the
  worker accepts: an offer lapses after 48 hours (`OFFER_HOURS`). Workers
  can decline an invitation or offer and withdraw until hired; an
  organization can withdraw an unanswered invitation. "Accept" from an
  organization (the pre-C3 API) now sends an offer. A lapsed offer can be
  sent again. An offer holds a seat while it's live, so an organization
  can't have more offers out than open spots, and claims and invitations
  can't take an offered seat. On a closed job only the close-outs remain.
- **Ending is final for that job** (decision for Caden): once a worker
  withdraws or declines, or the organization withdraws an invitation or
  closes it as not selected, that worker and job can't start again; the
  worker is asked to confirm first. Closing an account withdraws open
  applications, invitations and offers, each with a history line.
- **Applicants (C3.2)**: `/hiring/[jobId]/applicants` is a table of the
  people who applied or claimed (invitations, and hires that began as one,
  stay on the job page's Workers list until the Invites view in C3.3). The
  recruiter picks the columns: applied date, stage, free days on the job's
  dates, the credentials the job or its jurisdiction requires (circulator
  ones on petition jobs only; any training course counts), and the job's
  work-type metrics
  (each with its sample), show rate and verified shifts. One column sorts
  at a time; a worker who doesn't share the sorted value sits in a separate
  "not shared" group in arrival order, never ranked as zero. Filters
  (stage, applied since, free on a job day, holds the required
  credentials) narrow what was shared and never drop someone for not
  sharing. Bulk steps: in review, offer (earliest applicant first while
  spots last) and not selected with one reason. There is no overall score,
  and political answers are never a column, filter or sort.
- **Applicant page (C3.2)**: `/hiring/[jobId]/people/[engagementId]`: the
  stage, actions and history; free days and required credentials for this
  job; the live profile with political-fit answers (display only, issue
  overlap against this job's disclosure only on an application, claim or
  accepted invitation that is still open or worked, never on an
  unanswered invitation) while the worker
  has a relationship with the organization; and the copy taken when they
  applied.
  Supervisors' access to hired workers' pages comes later.
- **Invitations (C3.3)**: an organization invites a worker it already has
  a relationship with (C1) from the worker's or applicant's page, with an
  optional note the worker reads (also on the history). An invitation
  lapses after 7 days and can then be sent again, and one organization can
  send one worker at most 3 in any 7 days (withdrawn and resent ones
  count; the API answers 429 past that). There are no read receipts:
  opening one records nothing. The worker's inbox (`/jobs/invitations`)
  offers Accept, Decline, and Decline and mute: a muted organization's
  invitations read "Worker not found", as for any worker it can't reach
  (it isn't told, though it may notice); its jobs still show in the feed
  (a "do not match" answer hides them). An expired invitation can be muted
  from the inbox too. Decision for Caden: a worker can't turn a lapsed
  invitation into an application on their own; the organization resends
  it, or the worker declines (which ends that job for them).
  Mutes can be lifted from the inbox, are audited, and are in the data
  export with the invitation notes. The organization's Invites view
  (`/hiring/[jobId]/invites`) lists who was invited, by whom, the note and
  what happened. `prisma/c3-hiring.sql` adds `Engagement.inviteNote`,
  `inviteExpiresAt` and the `OrgMute` table. The API invitation accepts
  `{ workerId, note? }`.
- **Matches (C3.4)**: `/hiring/[jobId]/matches`, a separate tab from
  Applicants, lists workers who turned on "organizations can find me" for
  the job's kind of work, confirmed under the wording that says what
  Matches shows (`SHARING_TEXT_VERSION` was bumped, so everyone is asked
  again), and whose home area is within the distance they'd travel to the
  job's city. Never anyone already on the job, anyone who muted the
  organization, or anyone whose own "do not match" answers rule the job
  out, applied exactly as in their feed (Private answers are never used;
  an organization boundary applies even to a job without a disclosure).
  Published or paused jobs only, so a draft's city or campaign can't be
  moved around to probe. Each column is one fact with its evidence from
  what the worker shares with any approved organization (even one they work
  with); distance is sent in 5-mile bands only; there is no combined score.
  Only approved organizations see matches, and a match can be invited
  without an earlier relationship (the only exception to C1's no-directory
  rule, because the worker opted in). Decision for Caden: an organization
  with several published jobs that disclose different campaigns can still
  notice a worker who appears for one and not another; the alternative is
  not applying boundaries to Matches at all. Distances use bundled Census tables
  (`src/data/geo`, ZIP and place centroids, public domain; rebuild with
  `scripts/geo/build-geo.mjs`; consolidated city-counties and alternate
  names such as "Nashville" or "Honolulu" are included, accents don't
  matter, and places sharing a name in a state are left out rather than
  guessed, unless a town's same-name census-designated place lies within 10
  miles of it, which makes them one place). A worker whose
  home area Turfcut can't place (unknown, or a city name shared by several
  places) isn't matched, and their profile says so. `/hiring` shows each job's match count.
- **Notifications (C3.5)**: in-app notices for hiring steps
  (`/notifications`, a bell with the unread count in the header). Workers
  hear about invitations, offers, not selected, withdrawn invitations and
  closed jobs; an organization's contact for the engagement (else its
  hiring staff) hears about applications, claims, and answers to its
  invitations and offers. Never the person who took the step; "in review"
  stays quiet. Only the kind and the engagement are stored; the words are
  drawn when shown, and staff who leave an organization stop seeing its
  notices, as do members whose role no longer includes hiring. A worker's
  notices about invitations their own "do not match" answers rule out are
  never shown. Reading is private: nothing records or shows it to anyone
  else, and only "Mark these as read" marks the notices on the page (never
  newer ones). In the worker's export. Closing an account ends the
  worker's open engagements without notices (their name becomes "Former
  worker"). Email and push come later.
- **Closing a job (C3.5)**: owners and recruiters can close a published or
  paused job from its page. Open applications and offers end as not
  selected ("another reason", with Turfcut's note that the job closed),
  invitations are withdrawn, each worker is notified (not for ones that had
  already lapsed); people already hired stay hired and can still be
  scheduled. It can't be reopened.
- **Credential checks (C3.6a)**: on `/org/credentials` (owners and
  compliance members of an approved organization), an organization records
  that it checked a credential of a worker it hired (claimed, active or
  completed on one of its jobs) who shares credentials with it, and how:
  "checked the state's registry", "saw the original document" or, once it
  opened a photo the worker shared (C3.6b), "looked at the worker's proof
  photo". Recording appends a row that supersedes the
  self-reported one (`WorkerCredential.verificationMethod`, added by
  `prisma/c3-hiring.sql`), names the person who checked and is audited
  with the organization. Nobody verifies their own credential, an expired
  one isn't verified, and a worker's edit makes it self-reported again.
  The worker sees which organization verified each credential, how and
  when, even if the person who checked later leaves that organization.
  Other organizations see "Verified by an organization" and how, never
  which one. Organizations never see a credential's number, so a registry
  check is by the worker's name, and is offered only for circulator and
  notary credentials with a state. Already ran `c3-hiring.sql`? Run it
  once more before deploying C3.6: every credentials screen reads the new
  column. Decisions for Caden: an organization can't take back a check it
  recorded by mistake (only the worker's edit resets it; a withdrawal row
  could come later), and a worker whose shared history names a single
  organization lets others guess which one verified.
- **Proof photos (C3.6b)**: a worker adds a photo of their Colorado
  circulator training certificate (front and back) to a training credential
  with the state CO and a training date that has passed, on
  `/profile/credentials`. Sharing is off until they tick it, per photo, and
  the form says an organization sees everything printed on the certificate.
  JPEG or PNG only, up to 4 MB and 40 megapixels, 12 uploads a day; a large
  phone photo is shrunk in the browser first, then the server re-encodes it
  as a fresh JPEG (upright, at most 2400 px, no location or camera details),
  seals it with AES-256-GCM under `CREDENTIAL_PROOF_KEY` (a key id byte is
  reserved for rotation; the photo's id is bound in), and stores it in the
  private `credential-proofs` bucket (`c3-hiring.sql` creates the bucket
  when Supabase Storage is present). Only the worker,
  and owners and compliance members of an approved organization that hired
  them (claimed or active, not completed) while they share credentials with
  it, can open a shared photo, through `/api/credential-proofs/[id]`
  (signed in, never cached, never a link to the bucket; a member's looks are
  limited to 120 an hour). Each look and download is recorded only once the
  photo is really served, and listed under the photo for the worker by
  organization: how many times, the last one, and downloads. Once an
  organization has opened one since the credential's last edit, it can
  record "looked at the worker's proof photo" as how it checked; the photo
  alone never changes the verification level. Photos are deleted (a
  `CredentialProofDeletion` row with the reason, then the file) when the
  worker deletes one, removes the credential or edits it into one that takes
  no photo, closes the account, or a year after the training date (or after
  the upload, if the date was later moved forward); access stops at once,
  and a daily purge (`/api/cron/purge-proofs`, Vercel Cron, bearer
  `CRON_SECRET`) deletes what's due, retries files from the last 30 days'
  deletions, and removes any stored file older than an hour that has no
  row. The export includes the photos (up to 3 MB of them; the README inside
  points to the Download link under each photo for the rest), their history
  and every look. The export is still one response, so a worker with a very
  long history and 3 MB of photos could meet the host's response limit; a
  streamed export is a follow-up if that happens. Setup: the bucket,
  `CREDENTIAL_PROOF_KEY` and `CRON_SECRET` (README "What needs Caden").
  Counsel reviews the document handling before the pilot.
- **History**: every step is an append-only `EngagementEvent`, shown the
  same way to the worker and the organization, and in the worker's data
  export (`engagement-history.csv`). `prisma/c3-hiring.sql` adds the
  statuses (OFFERED, DECLINED, WITHDRAWN) and the table, and gives each
  existing engagement its opening event. Run it **before** deploying the
  C3 code; it is safe to run again, so a second run after the deploy fills
  in any engagement made in between. Acceptance:
  `tests/acceptance/c3-hiring.ts`.

## M10 scope — self-serve admin (in progress)

Turfcut staff run the platform without SQL, organizations manage their own
roles, and every administrative act is recorded with who, what and why. The
plan (approved Oct 20) builds the staff console first, then organization
roles, one slice at a time.

### M10.1 — the staff gate and the staff ledger (done)

- **Staff is a flag, not a role.** `Profile.staffSince` marks a Turfcut
  staff account; it is independent of the account's role, so a staff member
  can also be a worker or an owner. Nobody is staff until the flag is set
  by hand (below); the app never sets it.
- **`/admin` is the console's shell.** Staff only. Anyone else — signed
  out, a worker, an organization role — gets the same 404 page, with the
  same title, as any address that doesn't exist, so the console is never
  confirmed to someone who can't use it. The overview shows the queues the later slices manage (organizations
  awaiting approval, current jurisdiction profiles and how many the publish
  gate refuses) and the last ten staff acts.
- **`AdminAction` is the staff ledger.** One row per act: who (the staff
  profile), what (`org.approved`, …), on which record, for which
  organization, and why, in the staff member's words. A reason is required
  in code and by the table; the row is append-only (an update or delete is
  refused by the database) and server-only (no Data API grants). Staff
  notes stay out of the organization's own audit trail.
- **Where staff find it.** Settings shows an "Open admin" link to staff of
  every role; organization roles also get Admin at the end of the desktop
  rail and in More. The phone bar's picks stay the role's own work.
- **Migration:** `prisma/m10-admin.sql` (safe to run again; later slices
  extend the same file). Checks: `tests/acceptance/m10-admin.ts`.

### M10.2 — the organization approval queue (done)

- **Admin → Organizations** lists who is waiting (oldest first) and who is
  in, each with its owner's sign-in email, member count, the three
  publish-gate items the organization records itself (contractor terms,
  classification review, legal contact) and its jobs by status. The detail
  page adds Turfcut's decisions on it so far, newest first, with the staff
  member's name and reason.
- **Approve, or withdraw approval, with a reason.** One transaction records
  the standing, `Organization.approvedAt` (kept after a withdrawal, so
  Settings can say the approval was withdrawn rather than never given), the
  ledger row, and an in-app notice to every current owner (`ORG_APPROVED`,
  `ORG_APPROVAL_REVOKED`: the decision and where to look, never the
  reason). The update is conditional on the standing it changes from, so
  two staff deciding at once can't record the same decision twice.
- **What approval gates** is unchanged from M2: publishing a job, seeing
  worker profiles, what workers share with "any approved organization",
  public campaign pages, credential verification. Withdrawing approval
  blocks the next publish with the existing message.
- **Migration:** the same `prisma/m10-admin.sql` (two notice kinds, the
  column, a backfill of `approvedAt` from `createdAt` for organizations
  already approved, and the notice-subject check relaxed for `ORG_*`
  notices, which have no subject row).

### M10.3 — jurisdiction rule profiles (done)

- **Admin → Jurisdictions** lists every place and every version of its
  rules, newest first, with its standing (current, proposed, superseded),
  approval and expiry, effective date, and the open jobs under it. A
  version's page shows the rules as the gate reads them, each open job and
  what freezes it, the other versions of the place, and Turfcut's decisions
  on it.
- **A city profile covers that city only (demo audit, Nov 2026).** A job
  in Aurora can't publish under the Denver profile. It's filed under
  Aurora's own profile or a statewide CO one (no locality), and the publish
  gate says which to pick. A statewide profile covers every city in its
  state. Jobs already published keep running, and their rules line says
  "Aurora, CO · filed under Denver rules v1" instead of passing as Denver.
  The rules line on job cards and job pages names the job's own city
  ("Aurora, CO (statewide rules v1)").
- **Hiring pauses with the rules and the organization's approval (demo
  audit, Nov 2026).** A published job whose rule profile fails the gate
  (expired, unapproved, superseded, not yet effective), or whose
  organization Turfcut no longer approves, leaves the workers' feed.
  Applying, claiming, inviting, sending an offer and accepting one are
  refused with the reason ("Hiring is paused on this job: …"), not only
  scheduling. The check runs again under the worker and job locks, so an
  approval withdrawn or rules lapsing meanwhile stops any hire that
  hasn't reached that check yet. Review, decline and withdraw still work.
  People already hired keep their place, and scheduling them follows its own freeze.
  Everything opens again once the reason clears.
- **A rule change is a new version.** "Propose a new version" prefills the
  form from the current rules: pay methods (ticking per-unit records
  counsel's explicit per-unit approval, which the gate requires), the three
  circulator requirements, notes, an optional effective date, and the
  reason. The proposal is version N+1 of the place, not current and not
  approved, so nothing changes for any job yet. A new place starts at
  version 1.
- **Approval moves what fits and freezes the rest.** Recording counsel's
  approval (with an optional expiry) makes the version current and
  supersedes the previous one. Open jobs on the old version whose pay
  method the new rules allow move to it, each with a `job.jurisdiction_moved`
  entry on its own audit trail; the rest stay on the superseded version,
  frozen by the existing hard stop, and their organizations' owners and
  recruiters get an `ORG_JOBS_FROZEN` notice. A current version whose
  approval lapsed is renewed in place.
- **Withdraw and retire.** Withdrawing a current version's approval freezes
  everything under it (and tells the organizations); a proposal that won't
  be approved is retired (never current, nothing was ever filed under it).
  A proposal older than the version in force can't be approved over it. A
  version approved ahead of its effective date moves the jobs that fit but
  they stay frozen until that date, and their organizations are told.
- **One lock per place.** Every write to a place's versions takes the
  place's advisory lock first, so two staff acting at once can't make two
  "version 2"s (the unique index can't tell statewide profiles apart) or
  two current versions.
- **The organization's side.** A published job that froze under it shows a
  Frozen panel on its job page with the reasons and the edit link (the gate
  itself now says "superseded by a newer version; the organization has to
  file the job under the current rules", words a worker can read too). The hard stop is otherwise unchanged:
  publishing, scheduling, posting a seat and claiming one already refuse
  under an unapproved, superseded, lapsed or not-yet-effective profile.
  Expiries last through the day counsel named.
- **Migration:** the same `prisma/m10-admin.sql` (the notice kind and three
  columns on `JurisdictionProfile`: who proposed, who approved, when it was
  superseded).

### M10.4 — the audit viewer and the people lookup (done)

- **Admin → Audit** is one timeline of the organizations' and workers' own
  audit events and Turfcut's ledger rows, newest first, fifty at a time with
  an "Older" cursor. Filters: part of an action name, record type and id,
  actor (account id), a date range, and a Ledger quick filter that pins the
  five ledger moments (`job.published`, `shift.reviewed`, `payout.approved`,
  `payout.created`, `pay.statement_closed`; a kind filter narrows it further).
  Days are UTC. A record with a console page (organization, jurisdiction
  version, account) is linked; an event on a worker's record links to the
  worker's account. Actors are named the way the app names them; a system
  event says System. Details are an allowlist: staff acts and the
  organization's own events (jobs, shifts, pay, organizations, members,
  invites, campaigns, jurisdictions, engagements, accounts) show them; an
  event on a worker's own record (sharing, consent, availability, muted
  organizations, credentials, experience) and any new kind of event shows
  "details withheld", and an engagement event drops the consent version it
  snapshots. Chat and block-list events never appear. The
  `political_preferences.consented` row itself (the action and the
  worker's name) still appears: the trail records that act on purpose.
- **Admin → People** finds an account by sign-in email (prefix), name, a
  campaign handle (the organization's members) or an account or worker id,
  and shows who they are and where they belong: role, organization and its standing,
  sign-in email, when the account was made or closed, pending invites, the
  account's own membership history, and Turfcut's acts on it. It never
  shows what a worker shares with organizations, their political-fit
  answers, their scorecard or their messages (a test greps the module for
  any such access).
- **Two support actions, with the owner's own rules.** Resend a pending
  invite (the organization must be approved; its daily invite limit
  applies, checked against the invite's own organization; an address that
  can't join is never emailed, and while the owner is never told why, the
  staff member is: the page hides Resend for an account that can't accept,
  and the action says when no email went out; a failed send revives
  nothing) and remove a member (the last owner stays;
  the login, role and history stay; access ends). The organization's own
  audit trail records "by Turfcut staff"; the ledger records who and why.
- **No migration:** M10.4 reads and writes tables that exist.

### M10.5 — campaign verification (done)

- **Admin → Campaigns** lists public campaign profiles (published, organization
  approved) that nobody has verified yet, longest-public first, and the ones
  that carry the mark. A profile page shows the organization, its owners
  and sign-in emails, its posts and bio (a draft's bio stays hidden), and
  Turfcut's decisions so far.
- **Verify or remove, always with a reason.** Verifying says Turfcut
  confirmed the profile is the organization's official account. The
  decision is one conditional update that holds only while the profile is
  still unverified, still public, and still has the name and handle the
  staff member looked at; a rename in between voids it. Removing works at
  any standing. Both write a ledger row with who and why; the
  organization is not sent the reason.
- **The mark** is a "Verified" badge on the public page, the directory, the
  campaign card on a job, post cards (feed, permalink, profile), the Today
  strip, a shared link's title (profile only), and `verified` in the public JSON. It is information, never a
  ranking input: the directory order, the feed and matching don't read it
  (the isolation test and an acceptance check cover this).
- **The mark comes off by itself** when the organization changes a
  verified profile's name or handle, unpublishes it, or Turfcut withdraws
  the organization's approval (its trail or the ledger row records it); a
  bio or image edit keeps it. Renames and verification take the same
  per-profile lock, so a rename can't slip past a verification. The
  organization's campaign page says whether the profile is verified.
- **In a shared link** the mark is a suffix of the title after the handle
  ("Name (@handle) · Verified on Turfcut"), where the profile's own words
  (name, bio) can't reach.
- **Migration:** `prisma/m10-verification.sql` (also in
  `supabase-manual-setup.sql`): `CampaignProfile.verifiedAt` and
  `verifiedById`, both null or both set; neither is granted to the API
  roles (the app serves the mark). Run it after `m10-admin.sql` and before deploying this code.

### M10.6 — organization roles (done)

- **Custom roles.** An owner builds roles for the seats the six built-in
  roles don't fit: **Members → Roles**. A role is a name, a short
  description and, for each area of the access map, none, read or full
  (an area is offered only at the levels the built-in roles use there: Pay
  and Members are full or nothing). The form starts from a preset, which
  is any built-in role's row of the map (so **Compliance** is offered here,
  as a preset: classification review and credential checks, read on jobs
  and settings), or blank. Up to twenty live roles per organization; names
  are unique whatever their case. Roles are never deleted: a role nobody
  holds (no member, no pending invite) is archived, and its name stays
  taken.
- **Assigning.** Invite someone to a role, or change a member's role, from
  the role select on **Members**, where your roles sit under the built-in
  ones. A member on a custom role has `Profile.role = CUSTOM` and an
  `orgRoleId` (a check keeps the two together); an invite carries the
  same pair. Each member shows a **role history** from the audit trail
  (joined as, then each change by role name).
- **One map, read once per request.** The session resolves a custom-role
  member's grants with the profile (`grants` on the session); a built-in
  role is its row of the map. `requireArea`, the API guards, the nav and
  every query for "who in this organization can do X" (`areaMembers`) read
  that and nothing else; the role lists that guarded pages before are gone.
  A custom role fails closed anywhere a check still asks by role alone, and
  an archived or missing role has no grants. Chat gets a `moderation` area
  for reports and removing reported messages (owners by default); creating
  and publishing jobs is the `jobsEdit` area, so a role with read on Jobs
  sees the list and cannot publish.
- **Delegating member administration.** Grant the **Members** area. A
  delegate invites, resends, revokes, changes roles and removes members,
  but only up to what they hold themselves: no role that reaches more than
  theirs, no owner seat, nobody who is an owner or has more access than
  they do. Building roles stays with owners, and the last owner can never
  be removed or demoted. Every check runs again in the transaction, under
  the membership lock.
- **Chat:** a custom role with full Messages can run teams and be a
  manager. A manager's chats end when their role loses Messages: the
  database trigger now watches the custom role too, and the app ends them
  in the same transaction when a role is narrowed or a member moves to a
  role without it; a trigger on the grant rows does the same if a Messages
  grant is deleted or lowered by hand. Moving someone from a role that had
  Messages to one that has it keeps them in. Chat names show a custom-role
  member's own name, else "Team member" (role names are the organization's
  own labels and aren't shown to workers).
- **Coherent by default.** Every custom role gets the Desk, and a role that
  hires, edits jobs or schedules shifts can also read the job list; they
  are added when the role is saved. A member whose role has no Desk lands
  on the first page their role reaches.
- **Applicants and jobs are different areas:** moving applicants, offers and
  invitations are Hiring; creating, editing, publishing and closing jobs
  are Create and publish jobs. For the built-in roles the two are the same
  rows of the map.
- **Migration:** `prisma/m10-roles.sql` (also in `supabase-manual-setup.sql`):
  `Role` gains `CUSTOM`, tables `OrgRole` and `OrgRoleGrant` (server-only),
  `Profile.orgRoleId` and `OrgInvite.orgRoleId`. Run it after
  `m10-verification.sql` and before deploying this code.

### Turfcut staff — making an account staff

Only by hand, in the Supabase SQL editor, after `prisma/m10-admin.sql`:

```sql
update "Profile" set "staffSince" = now() where "id" = '<auth user id>';
```

The id is the account's Supabase auth user id (Authentication → Users). To
revoke, set the column back to `null`. Keep it rare: a staff login can
approve organizations and change jurisdiction rules.

## M9 scope — money, visibly

Pay is transparent on both sides: a worker can show what they were paid
and why, an organization can show what it paid and how it handled
disputes, and a dispute has a clock.

- **Dispute threads.** A pay dispute is a conversation: the worker and
  the organization's owner or finance write in it (up to 2,000
  characters a message, 30 an hour); the shift's supervisor can read it,
  never write. Opening, each message, the resolution and a missed
  deadline send in-app notices to the other side (`DISPUTE_*`). Messages
  are append-only (`PayDisputeMessage`).
- **The clock.** A first reply within **3 business days** and a
  resolution within **10** (Monday to Friday, UTC; `src/lib/dispute-sla.ts`),
  counted from when the worker opened it. Overdue is a flag and a notice,
  never an automatic outcome: the Desk counts due-today and overdue
  disputes, the Pay tab sorts overdue first, the worker's Earnings show
  the same deadline, and the pay roles are told once per dispute when one
  is missed. The resolution's business days are recorded on the statement.
- **Receipts.** Every payout transfer is a receipt, numbered per
  organization (`R-000123`, `PayoutTransfer.receiptNo`, assigned under
  the organization's receipt lock; existing transfers are numbered by the
  migration in the order they were recorded). Under Earnings → Receipts
  a worker sees each one with the lines it paid (the formula, the shift,
  the job, the dispute if any), where it went (the Stripe account's last
  four) and the Stripe reference; a reversal or a failure is recorded on
  it, and it keeps its number and lines. Printable (browser print, no
  dependency). `PAYOUT_SENT` and `PAYOUT_REVERSED` tell the worker once
  each. The account export's `transfers.csv` carries the number.
- **Statements.** One per organization per calendar month (UTC), under
  Pay → Monthly statements, numbered `S-2026-10`. The month's row
  (`Statement`) is written the first time an owner or finance looks at
  it after the month ends, with its totals frozen then: pay recorded (and
  the platform fee), payments sent, reversals, and corrections to earlier
  months. Its lines are always read from the ledger by period, so the
  document can't disagree with it; a correction after close (an
  adjustment, or a line withdrawn by a re-review) lands on the month it
  happened in and names the statement it corrects, and the closed
  statement says so without changing. Sections: totals, by campaign,
  every line with its receipt, payments, corrections, and the month's
  disputes with their business-day handling (on time or late, per
  dispute; nothing is aggregated per worker). Printable, with a matching
  CSV (`/pay/statements/<period>/csv`). Statement rows are append-only
  and server-only.
- **Data.** `prisma/m9-money.sql`: `PayDisputeMessage`, the new
  notification kinds and subjects (`Notification.disputeId`,
  `.transferId`; one subject per notice, checked), `PayoutTransfer.receiptNo`
  (unique per organization), `Statement` (unique per organization and
  month). Nothing recorded changes; the receipt number is the one new
  column filled in on an append-only table, inside the migration.
- **Acceptance:** `tests/acceptance/m9-money.ts` (`run.sh m9`).

## M8 scope — open shifts (slice 2: shift slots)

Availability (slice 1) shipped with C2 (`WorkerAvailability`). M8 adds the
scheduler's side: picking a worker in the schedule form shows their
availability (only if they share it with the organization, as in C2) and
says, without blocking, when the shift falls outside it.

- **Posting.** On a job's page, owners, recruiters and supervisors (the
  scheduling roles) post an open shift: times, seats (1–200), staging point,
  supervisor, turf and notes for the crew. Times and place are fixed once
  posted; to change them, close it and post another. Seats can grow, and
  can shrink no lower than the seats already taken. Posting obeys the
  jurisdiction hard stop: a superseded, unapproved or expired rule profile
  freezes it, with the reason, as it freezes scheduling.
- **Taking a seat.** People hired on the job see its open shifts under
  Shifts and take a seat, first come, first served. A seat is final at
  once and becomes an ordinary shift on their calendar, with the slot's
  details. It runs under the worker's lock and then the slot's, so two
  people can't take the last seat and no one double-books across
  campaigns (the usual overlap check). A worker gives a seat back by
  cancelling the shift, under the usual cancellation rules; the seat
  frees up. Closing an account gives back its future seats.
- **Finding them.** Today shows "N open shifts on your jobs" and the job
  page shows the count for that job, both linking to the list under
  Shifts. Closed slots aren't offered; a slot the worker can't take (a
  shift they already have then, or a paused jurisdiction) says why in place
  of the button. In a rush, a worker is told "full" or "busy, try again",
  never an error page; a database index allows one live seat per worker
  per slot as a backstop.
- **Staff.** Close a slot to sign-ups (seats already taken stay
  scheduled), change its seats, or place a hired worker by hand, even on
  a closed slot. Each step is audited (`shift_slot.*`, and
  `shift.scheduled` with `by: WORKER | STAFF`).
- **Availability only orders the worker's own list.** Shifts that fit the
  availability they set come first, labelled in plain words ("Fits your
  availability"), worked out in their own browser and time zone
  (`src/lib/shift-slots.ts`). It is never a score, never shown to staff
  here, and never decides who gets a seat.
- **Data.** `ShiftSlot` and `Shift.slotId` (`prisma/m8-slots.sql`).
  Server-only: RLS on, no policies, no grants
  (`src/lib/migration-grants.test.ts`). Seats taken are the slot's shifts
  that aren't cancelled; nothing is counted twice. The one-seat index
  (`Shift_slot_seat_key`) lives only in the SQL, like the other partial
  indexes: schema.prisma can't express it, so never run `npm run db:push`
  against a database that has it (it would drop them). Use the SQL files.
- **Acceptance:** `tests/acceptance/m8-slots.ts` (`run.sh m8`).

## M7 scope — field truth and leaving cleanly

- **Supervisor corrections.** On a shift's activity log, an owner or
  supervisor can **correct** any of the worker's entries — its time, or a
  count, or a packet's sheets and signatures — or **enter a missing entry**
  (a forgotten check-out, work older than the 24-hour offline window) at a
  stated time, with a reason the worker sees. Nothing is edited: a
  correction is a `CORRECTION` work event naming the entry it supersedes,
  signed by the supervisor; an entered entry is an ordinary event in the
  worker's name marked `enteredBy`. Every reader — shift state, the live
  clock, the scorecard, pay — applies corrections the same way
  (`lib/corrections.ts`; newest signed correction per entry wins).
- **Checked by replay.** A correction is refused if the shift couldn't have
  happened that way (two check-ins, a break ending before it starts, a
  packet returned before it went out, work logged after check-out, a time
  more than 2 hours outside the schedule, a count outside 1–500).
- **Pay follows.** Allowed only until the shift's pay is approved for
  payment (after that, finance adjusts). Pay already recorded from the old
  entries is withdrawn like after a recount, and the supervisor approves
  the shift again at the corrected figure; a finance hold carries over.
- Workers see each correction on the shift page and on Earnings, and can
  dispute as before. `POST /api/shifts/:id/corrections` mirrors the screen.
  Whoever entered or corrected a shift's entries counts as having set its
  pay, so the two-person rule keeps them from approving that pay.
- **Your data.** Settings → Your data: a worker downloads everything
  Turfcut holds about them (`GET /api/account/export`, a ZIP of JSON and
  CSV: profile, experience, every consent version, every metric version,
  engagements, shifts, the field ledger, reviews, pay lines and their
  history, transfers, disputes, messages sent). No dependency: the ZIP is
  written by `lib/zip.ts` (stored entries).
- **Closing an account.** Same place, two steps (a typed phrase). Refused
  with the reasons while anything is open: pay on the way, a transfer in
  flight, an open dispute, a live shift, or entries on this phone not yet
  synced. On closing: the login is deleted (Supabase admin API), the name
  becomes "Former worker" and the phone is cleared, `closedAt` is set on
  Profile and Worker, unstarted shifts are cancelled in the worker's name
  with `accountClosed: true` (never a no-show — owner decision), open
  applications and invitations are withdrawn. The ledger, pay, consent and
  metric versions, reviews and messages stay exactly as recorded (rule 3).
  Closed workers are hidden from People, can't be invited, their profile is
  not found, and any remaining session is refused.

**Already on C1? Worker sharing (C2)** — run `prisma/c2-consent.sql` once
in the Supabase SQL editor, after `c1-roles.sql` and `rate-limit.sql`. It adds
`WorkerSharing`, `WorkerAvailability` and `WorkerCredential`: append-only,
server-only, and empty until workers save a choice. Until then every worker
gets the defaults (organizations they applied to see everything they saw
before; nobody can find them).

**Already on M6? Field truth (M7)** — run `prisma/m7-migration.sql` once
in the Supabase SQL editor (`closedAt` on `Profile` and `Worker`).

**Already on M5? Offline field day (M6)** — run `prisma/m6-migration.sql`
once in the Supabase SQL editor (two nullable columns on `WorkEvent`).

## M5 scope — review and in-app payouts

- **Pay is calculated, never typed.** When a supervisor approves a shift, the
  server records its pay line from what review verified: hourly = verified
  hours (check-in to check-out, minus breaks, corrections applied) × rate;
  shift rate = the rate; per accepted unit = the latest batch count's
  accepted signatures (or verified contacts) × rate. The formula is saved on
  the line ("3h 30m verified × $25.00/hr") and never recalculated. A
  per-signature shift can't be approved before its batch count.
- **Two approvals, two people.** Supervisors approve the work; owners and
  finance approve the pay on the **Pay** tab — never the person who made the
  shift's latest review. Extra pay from a dispute is approved by someone
  other than whoever decided it; deductions always apply (at once on
  approved pay, otherwise together with the shift's pay) — an open dispute
  or a hold never keeps an approved deduction out of the next payment. Pay
  can be held with a reason the worker sees, and released. A review can
  change only until its pay is approved; after that, changes are
  adjustments. A batch recount before then withdraws pay worked out from
  the old counts, and the supervisor approves the shift again (a dispute
  can't adjust the shift's pay until then; a finance hold carries over to
  the new line). Pay lines
  approved before M5 come over on hold and need a fresh approval.
  Hourly pay for more time than was scheduled is flagged to the approver.
- **Workers see their pay** on **Earnings** (from Today and Profile): gross
  totals per campaign and every shift's status — awaiting approval,
  approved, sending, paid, on hold, disputed.
- **Disputes.** A worker can dispute any reviewed shift's pay, approved or
  not (up to 3 times per shift). Unpaid pay waits. Owners and finance close
  it by keeping the pay (with a response), adjusting it (a new adjustment
  line — a deduction can't exceed the shift's pay), or recording that a
  supervisor re-reviewed the shift.
- **Stripe Connect payouts.** Workers set up payouts on Stripe's pages (bank
  and tax details never reach Turfcut). Finance pays a worker everything
  approved in one transfer; every transfer is recorded before money moves
  and carries a unique idempotency key, so retries and timeouts can't pay
  twice. Reversals put lines on hold. A partial reversal is shown on the
  Pay tab until finance records the returned amount (a settled deduction,
  so the ledger matches what the worker kept — and if the whole transfer
  is reversed later, it comes off the re-payment with the rest), optionally
  paying it again with a second person's approval. Stripe amounts that differ from what
  Turfcut recorded are shown for 30 days.
- **Platform fee: 15%** of approved pay, invoiced to the organization and
  never taken from the worker; saved on each line so a change is never
  retroactive.
- **Finance export**: CSV of pay lines recorded or paid in a period (a
  `paid_in_period` column marks the payments, so monthly exports add up) — payee, project, purpose, measure
  IDs, shift date, calculation, gross, fee, total cost, who reviewed and who
  approved, paid date and Stripe reference.
- **Append-only, enforced by the database**: pay lines, their status log,
  transfers, disputes, resolutions and handled webhooks can't be updated,
  deleted or truncated. A minimum-wage flag appears when a jurisdiction's
  rules list `minimumWageCents`.

## M4 scope — messaging

- **Direct messages**: one thread per hire, between the worker and the person
  who hired them (the inviter, the person who sent the offer, or —
  for instant claims — the job's creator, else the owner). Opens only once
  the hire is confirmed; read-only when it ends. If that contact leaves the
  organization, the worker can reopen the thread with a current contact, who
  sees it only from that point on.
- **Team chats**: owners, recruiters and supervisors create a chat for a
  campaign or team, tied to jobs, and add staff (managers) and workers hired
  on those jobs. Workers never add themselves. Managers' messages carry a
  "Manager" badge. Removed members keep read-only history up to their
  removal; a worker whose hire ends, or staff who leave the org or lose
  their role, are removed automatically (database triggers).
- **Safety**: workers can block an employer or manager (their new messages
  are hidden, history stays). Anyone can report a message; reports go to the
  org owner's queue (**Messages → Reports**) and the audit log, and the
  owner can remove a reported message.
- **History is append-only**: edits (within 5 minutes, marked "edited") and
  deletes ("Message deleted") are new rows; the original is never changed.
- **Attachments**: documents only (PDF, Word, Excel, text; up to 4 MB). Photos
  are refused everywhere, and documents are scanned for pictures (scanned
  PDFs, embedded images, images encoded as text). The composer shows
  "Do not photograph or share signed petition sheets." while a file is
  attached, a refused photo is answered with the same words, and the rule is
  in the guide for workers and organizations.
- **Live updates**: Supabase Realtime, filtered by row-level security, with a
  15-second refresh as a fallback. Unread counts per thread and on the
  Messages tab. No push or email yet — `onMessageSent` in
  `src/lib/chat-hooks.ts` is the hook a future notifier registers on.
- Chat never reads or shows political-fit answers.

