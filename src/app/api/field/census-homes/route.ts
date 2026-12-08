import { apiArea, fromAnotherSite } from "@/lib/api-session";
import { allow } from "@/lib/rate-limit";
import { booksFor, countHomes, readCountArea } from "@/lib/census";

/** The size of walkbook the suggestion is worked out for (the cut form's own default). */
const PER_BOOK = 40;

/**
 * POST /api/field/census-homes { polygon }
 * About how many homes are in a drawn area, from the Census Bureau's 2020 count, asked for live. For whoever may
 * see the Field map. Only the area's bounding box leaves Turfcut: no address, no person, none of the app's data.
 * Answers `{ homes, people, blocks, partial, year, books, perBook }`, or `{ error }` in words to show as they are.
 */
export async function POST(req: Request) {
  if (fromAnotherSite(req)) return Response.json({ error: "This request didn't come from Turfcut." }, { status: 403 });
  const auth = await apiArea("field", "read");
  if ("error" in auth) return auth.error;
  if (!(await allow("census", auth.session.orgId))) return Response.json({ error: "That's a lot of counts in a minute. Try again shortly." }, { status: 429 });
  const body = (await req.json().catch(() => null)) as { polygon?: unknown } | null;
  const area = readCountArea(body?.polygon);
  if (!area.ok) return Response.json({ error: area.reason }, { status: 400 });
  const est = await countHomes(area.turf);
  if (!est) return Response.json({ error: "The Census Bureau's service didn't answer. Try again in a moment." }, { status: 502 });
  return Response.json({ ...est, books: booksFor(est.homes, PER_BOOK), perBook: PER_BOOK }, { headers: { "Cache-Control": "no-store" } });
}
