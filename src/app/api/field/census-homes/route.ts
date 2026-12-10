import { apiArea, fromAnotherSite } from "@/lib/api-session";
import { check, retryAfter } from "@/lib/rate-limit";
import { booksFor, countHomes, readCountArea } from "@/lib/census";
import { DEFAULT_STOPS_PER_BOOK } from "@/lib/walkbooks";
import { countDoorsInArea } from "@/lib/walkbooks-data";

/** Up to five pages of blocks within one 12-second clock: room for that and the answer. */
export const maxDuration = 30;

/**
 * POST /api/field/census-homes { polygon }
 * About how many homes are in a drawn area, from the Census Bureau's 2020 count, asked for live. For whoever may
 * see the Field map. Only the corners of a box around the drawing leave Turfcut: no address, no person.
 * Answers `{ homes, blocks, partial, year, doors, books, perBook }` (doors: the organization's own doors with a map
 * point, on its walkbooks, inside the drawing; null when not known) (books at the cut form's own default size; 0 when the
 * count is partial), or `{ error }` in words to show as they are.
 */
export async function POST(req: Request) {
  if (fromAnotherSite(req)) return Response.json({ error: "This request didn't come from Turfcut." }, { status: 403 });
  let auth;
  try {
    auth = await apiArea("field", "read");
  } catch (e) {
    console.error("[turfcut] census homes: session check failed", e);
    return Response.json({ error: "Couldn't check your sign-in just now. Try again." }, { status: 503 });
  }
  if ("error" in auth) return auth.error;
  const verdict = await check("census", auth.session.orgId);
  if (verdict === "unavailable") return Response.json({ error: "Couldn't count just now. Try again in a moment." }, { status: 503 });
  if (verdict === "limited") return Response.json({ error: "That's a lot of counts in a minute. Try again shortly." }, { status: 429, headers: { "Retry-After": String(Math.max(1, await retryAfter("census", auth.session.orgId))) } });
  const body = (await req.json().catch(() => null)) as { polygon?: unknown } | null;
  const area = readCountArea(body?.polygon);
  if (!area.ok) return Response.json({ error: area.reason }, { status: 400 });
  // The organization's own doors there, beside the Census figure, asked for at the same time. Not having it (an
  // error, or five seconds gone) never costs the count.
  const doorsAsked = Promise.race([
    countDoorsInArea(auth.session.orgId, area.turf),
    new Promise<null>((done) => setTimeout(() => done(null), 5_000)),
  ]).catch((e) => {
    console.error("[turfcut] census homes: counting the organization's doors failed", (e as { name?: string })?.name ?? "Error", (e as { code?: string })?.code ?? "");
    return null;
  });
  const est = await countHomes(area.turf);
  if (!est) return Response.json({ error: "The Census Bureau's service didn't answer. Try again in a moment." }, { status: 502 });
  const doors = await doorsAsked;
  // A partial count is a floor, not a size: no walkbook number is worked out from it.
  return Response.json({ ...est, doors, books: est.partial ? 0 : booksFor(est.homes, DEFAULT_STOPS_PER_BOOK), perBook: DEFAULT_STOPS_PER_BOOK }, { headers: { "Cache-Control": "no-store" } });
}
