import { allow, retryAfter } from "@/lib/rate-limit";
import { apiWorker } from "@/lib/api-session";
import { MAX_OUTCOME_BATCH, readSentOutcome, recordStopOutcomes, type SentOutcome } from "@/lib/stop-outcomes-data";

/**
 * POST /api/walkbooks/outcomes { outcomes: [{ clientId, stopId, outcome, answers, holding? }] }
 * (`holding`: the hand-over of the book the phone was showing; see recordStopOutcome.)
 * A worker's phone sends the doors it saved (with signal or without), oldest
 * first, up to 25 at a time. Each comes back saved, duplicate (already saved:
 * drop it) or rejected (with the reason to show). A door missing from the
 * answer hit a database failure: the phone keeps it and tries again. A door
 * that can't be read is rejected by itself; only a request that isn't a list of
 * 1 to 25 doors with their own ids is refused whole (400). A missing session is 401. The worker comes
 * from the session, never from the body.
 */
export async function POST(req: Request) {
  const auth = await apiWorker();
  if ("error" in auth) return auth.error;
  if (!(await allow("stop-sync", auth.session.workerId))) {
    return Response.json({ error: "Sending too often. The phone will try again in a minute." }, { status: 429, headers: { "Retry-After": String(Math.max(1, await retryAfter("stop-sync", auth.session.workerId))) } });
  }
  const b = (await req.json().catch(() => null)) as { outcomes?: unknown } | null;
  if (!b || !Array.isArray(b.outcomes)) return Response.json({ error: "Send { outcomes }." }, { status: 400 });
  if (b.outcomes.length === 0 || b.outcomes.length > MAX_OUTCOME_BATCH) return Response.json({ error: `Send 1 to ${MAX_OUTCOME_BATCH} doors.` }, { status: 400 });
  // A door that can't be read is answered as that door's refusal (the others still go); only one without even an id fails the request.
  const items: Array<SentOutcome | { clientId: string; unreadable: true }> = [];
  for (const raw of b.outcomes) {
    const it = readSentOutcome(raw);
    if (it) items.push(it);
    else if (typeof (raw as { clientId?: unknown } | null)?.clientId === "string") items.push({ clientId: (raw as { clientId: string }).clientId, unreadable: true });
    else return Response.json({ error: "A door had no id." }, { status: 400 });
  }
  if (new Set(items.map((i) => i.clientId)).size !== items.length) return Response.json({ error: "Each door needs its own id." }, { status: 400 });
  const results = await recordStopOutcomes({ workerId: auth.session.workerId, profileId: auth.session.userId }, items);
  return Response.json({ results }, { headers: { "Cache-Control": "no-store" } });
}
