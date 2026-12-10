#!/usr/bin/env bash
# Acceptance checks against a real Postgres: each script gets a fresh database
# built from prisma/supabase-manual-setup.sql plus the seed, then exercises the
# data layer end to end (locks, append-only rules, pay, sync, closure).
#
# Usage: PGURL=postgresql://user:pass@host:port tests/acceptance/run.sh [m5|m6|m7|c1|c2|c3|c4|rl|sec|s1|s2|s3|s4|m8|m9|m10|p1|p2|p3|p4|st|demo|hp|cr|ta|vol|w1|w2|w3|w4|w5 ...]
# Needs bash 4+ (macOS: brew install bash).
# PGURL points at the server (database "postgres"); the script creates
# turfcut_acc_<name> databases and drops them first if they exist. PGQUERY
# adds connection options to every URL, e.g. PGQUERY="?host=/tmp" for a
# Unix socket. The databases are left in place after the run for inspection.
#
# A setup failure (psql, seed) stops the run; a FAIL inside a script is
# reported and the remaining scripts still run, then the exit code is 1.
set -euo pipefail
cd "$(dirname "$0")/../.."
PGURL="${PGURL:-postgresql://postgres@localhost:5432}"
PGURL="${PGURL%/}"
PGQUERY="${PGQUERY:-}"
P="psql -v ON_ERROR_STOP=1 -q -X"
export PGOPTIONS="-c client_min_messages=warning"
checks=("$@"); [ ${#checks[@]} -eq 0 ] && checks=(m5 m6 m7 c1 c2 c3 c4 rl sec s1 s2 s3 s4 m8 m9 m10 p1 p2 p3 p4 st demo hp cr ta vol w1 w2 w3 w4 w5)
declare -A FILE=([m5]=m5-payouts.ts [m6]=m6-offline.ts [m7]=m7-corrections-closure.ts [c1]=c1-roles.ts [c2]=c2-consent.ts [c3]=c3-hiring.ts [c4]=c4-launch.ts [rl]=rate-limit.ts [sec]=grants.ts [s1]=s1-social.ts [s2]=s2-social.ts [s3]=s3-reach.ts [s4]=s4-kit.ts [m8]=m8-slots.ts [m9]=m9-money.ts [m10]=m10-admin.ts [p1]=p1-discovery.ts [p2]=p2-channels.ts [p3]=p3-sectors.ts [p4]=p4-photo-viewers.ts [st]=statements.ts [demo]=demo.ts [hp]=hiring-paused.ts [cr]=hiring-credentials.ts [ta]=turf-assign.ts [vol]=volunteers.ts [w1]=w1-walkbooks.ts [w2]=w2-stop-outcomes.ts [w3]=w3-console.ts [w4]=w4-candidate.ts [w5]=w5-polls.ts)
# Extra SQL run after the setup for a check (sec: re-running the lockdown,
# as it is designed to be, must leave message grants column-limited).
# m6: f1-signature-undo.sql and f2-location-sharing.sql run again on a database that already has the values must be no-ops.
# m10, p1: the migrations themselves must be safe to run on a database that already has everything (they run on the live project that way).
# p2: the same for channels, with M10's roles file run again after them (it redefines the staff chat trigger: channel membership must not depend on it).
# p3: pb1-phone-banking.sql then p3-sectors.sql run again on a database that already has both must be no-ops.
# vol: v1-volunteers.sql run again on a database that already has everything must be a no-op (it runs on the live project that way).
# p2-channels.sql runs once more at the very end on purpose: it redefines the participant guard that p2-dm-mentions.sql extends, so the checks prove which one must be last.
declare -A AFTER=([m6]="prisma/f1-signature-undo.sql prisma/f2-location-sharing.sql" [sec]=prisma/m4-0-rls-lockdown.sql [m10]="prisma/m10-admin.sql prisma/m10-verification.sql prisma/m10-roles.sql" [p1]=prisma/p1-discovery.sql [p2]="prisma/p2-channels.sql prisma/p2-threads.sql prisma/p2-dm-mentions.sql prisma/m10-roles.sql prisma/p2-channels.sql" [p3]="prisma/pb1-phone-banking.sql prisma/p3-sectors.sql" [vol]=prisma/v1-volunteers.sql [w1]="prisma/w1-walkbooks.sql prisma/w6-walkbook-notice.sql" [w2]="prisma/w1-walkbooks.sql prisma/w2-stop-outcomes.sql prisma/w6-walkbook-notice.sql" [w3]="prisma/w1-walkbooks.sql prisma/w2-stop-outcomes.sql prisma/w6-walkbook-notice.sql" [w5]="prisma/w1-walkbooks.sql prisma/w2-stop-outcomes.sql prisma/w5-polls.sql prisma/w6-walkbook-notice.sql")
for c in "${checks[@]}"; do [[ -v FILE[$c] ]] || { echo "unknown check: $c (m5, m6, m7, c1, c2, c3, c4, rl, sec, s1, s2, s3, s4, m8, m9, m10, p1, p2, p3, p4, st, demo, hp, cr, ta, vol, w1, w2, w3, w4, w5)"; exit 2; }; done
fail=0
for c in "${checks[@]}"; do
  db="turfcut_acc_$c"
  $P "$PGURL/postgres$PGQUERY" -c "DROP DATABASE IF EXISTS $db" -c "CREATE DATABASE $db"
  $P "$PGURL/$db$PGQUERY" -f tests/acceptance/supabase-shim.sql >/dev/null
  $P "$PGURL/$db$PGQUERY" -f prisma/supabase-manual-setup.sql >/dev/null
  if [[ -v AFTER[$c] ]]; then for f in ${AFTER[$c]}; do $P "$PGURL/$db$PGQUERY" -f "$f" >/dev/null; done; fi
  export DATABASE_URL="$PGURL/$db$PGQUERY"
  npx tsx prisma/seed.ts >/dev/null
  echo "== $c"
  out="$(mktemp)"
  # Each script prints PASS/FAIL per check and exits non-zero on any FAIL.
  if npx tsx --tsconfig tsconfig.json "tests/acceptance/${FILE[$c]}" >"$out" 2>&1; then
    echo "   $(grep -c '^PASS' "$out") checks pass"
  else
    fail=1
    grep -v '^PASS' "$out" | grep -v 'auth user could not be deleted\|^    at \|Missing environment' || true
  fi
  rm -f "$out"
done
exit $fail
