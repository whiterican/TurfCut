# Field ideas from other canvassing apps, and Census data

Caden, Dec 8 2026: take ideas from TurfBuilder and "Doors", and use Census
data for walkbooks. This is the plan. Nothing here is built except where it
says so.

Sources read on Dec 8: the TurfBuilder repository and its issue #190 (open
source), and the public product pages of GoCanvass, DoorLine, CampaignKnock and
Motion51. The four product pages are marketing and unverified. **No app called
"Doors" was found**; Caden to say which app he means (a link or the developer's
name), and it gets read the same way.

## What the Census can and cannot give

- **Can:** how many housing units and people each census block had in 2020,
  the blocks' shapes, and a geocoder that turns an address into a map point.
  All live and free, with no key for the block counts or the geocoder.
- **Cannot:** addresses or anything about a household. The Census Bureau never
  publishes them (Title 13). So Census data can size and plan turf, and put
  points on a map; the list of doors still comes from a file the organization
  brings.
- **Will not be used:** Census demographics (age, race, income, language) for
  choosing doors or people. CLAUDE.md rule 4: no demographic proxies. Housing
  unit counts only.

## Built in this PR: homes in a drawn turf

On the Field map's Assign turf panel, "Count homes here" asks the Census
Bureau's TIGERweb service for the 2020 blocks around the drawing and adds up
the housing units of the blocks whose centre is inside it: "About 1,186 homes
· 20 walkbooks of 60 · 2020 Census" (60 is the cut form's default size).
Only the corners of a box around the drawing leave Turfcut. `src/lib/census.ts`, `POST /api/field/census-homes`.

## Built next: map points for a file that has none

Caden said yes on Dec 8. On a file's card, "Add map points" sends the
addresses that have no point to the Census Bureau's batch geocoder, up to 1,000
a press, and stores the points it finds. What is sent: a row number, street,
city, state and ZIP. Never a name, a unit, a record ID, another column or an
app id. **Arizona addresses are never sent** (A.R.S. 16-168 F bars providing
voter-list data over the internet). Addresses the service can't find are
counted and left without a point. `geocodeImport` in `walkbooks-data.ts`.

## Next with the Census

1. **Census block on each address.** The geocoder returns the block. Cutting
   walkbooks block by block keeps a book on one side of a street grid.
2. **Coverage.** Built (Dec 9), without needing the block: beside the home
   count, "412 on your walkbooks" is the organization's own doors with a map
   point, on a walkbook, inside the drawing (a door in two files counts once).
3. **Count while drawing.** Built (Dec 9): once a drawing has sat still for
   two and a half seconds it is counted without a press, with "about 3 hours
   for one person" at a stated 20 doors an hour. The pace is a planning figure
   for sizing turf; it is never measured against a worker.

## Ideas worth taking, in the order I would build them

| # | Idea | Seen in | What it would be here | Needs |
|---|------|---------|-----------------------|-------|
| 1 | Door count and time estimate while drawing turf | DoorLine | The Census count above, live, plus "about 3 hours for one person" | **built Dec 9** |
| 2 | A door someone marked goes grey for everyone | Motion51 | Two workers on neighbouring books see each other's finished doors; no double knocks | nothing new |
| 3 | Briefing card pinned to the top of the route | Motion51 | The job's "what to say" at the top of the worker's walkbook | **built Dec 9** (the campaign's pinned posts, folded) |
| 4 | Tap a house on the map to record it | CampaignKnock | The walkbook map's pins open the same recording panel as the list | **built Dec 9** |
| 5 | Households: one stop, the people who live there | TurfBuilder #190 | Keep every voter at an address, not only the first (today the rest are skipped) | schema change |
| 6 | Auto-cut turf along streets, then split, merge, trim | GoCanvass | Suggested books from the file's points; staff adjust | **partly built Dec 9**: with map points, cutting walks the nearest street next instead of the next in the alphabet. Split is built (a walkbook nobody holds, after a stop you pick; outcomes stay with their doors). Join is built (another walkbook of the same file that nobody holds goes onto the end; its number is retired, never reused). Trim is built (one stop to the end of another such walkbook; the rest move up one) |
| 7 | Flag bad and duplicate addresses before import | GoCanvass | The import preview already lists skipped rows; add "couldn't be placed" from the geocoder | Census step 1 |
| 8 | Printable walk sheets | TurfBuilder #191, DoorLine | A print view of a walkbook for a paper backup | **built Dec 9** (Print walkbook: a tick box per outcome and a ruled line on each door still to do) |
| 9 | Join by link or QR code, no app store | GoCanvass, Motion51 | A volunteer link for a job, once volunteers are switched on | volunteers work |
| 10 | Photograph paper walk sheets and read them in | DoorLine | Not now: it needs an AI reading step and a review queue | new dependency |

Notes on the rest (Dec 9):

- **2, a marked door goes grey for everyone.** Already true by construction:
  a door is on one walkbook of a job and no other (cutting skips a door the
  job already has, by id or as the same address from another file), and the
  staff console shows every book's doors in their colours.
- **5, households.** Not built as written. Its point in TurfBuilder is the
  list of people at a door, and imported names never reach a worker's phone
  here. Without names it is only a count. Caden to decide if names at the
  door are wanted; that would change a standing rule.

- **Also built Dec 9, not from the list:** a "Next door" button on the
  worker's walkbook (the first door still to do, then the ones to come back
  to), a notice to the worker when staff hand them a walkbook, every walk
  sheet of a job printed in one go ("Walk sheets", a walkbook to a sheet),
  and "Hand out N walkbooks": the books nobody holds, one each, to the hired
  workers who hold none, in the order they were hired. That order is stated
  on the button and weighs nothing about a worker.
- **A second pass (Dec 9).** Once a walkbook has no blank door and none
  to come back to, the worker is told every door has an outcome and how
  many were not home, and a quieter "Try again" button offers those doors
  one after the other, going round. Nothing is re-cut and
  no door changes book.
- **Take back from people who left (Dec 9).** One press takes back every
  walkbook held by someone no longer hired on the job, so it can be handed
  out again. Their recorded doors stay.
- **Cut only a drawn area (Dec 9).** When a file has map points, staff can
  switch on "Only the doors inside an area I draw", tap the corners on the
  map, and cut just those doors. The rest stay in the file for a later cut.
  The map shows points only (up to 1,500 a file), never a name, and the
  choice of area is the organizer's own: nothing about the people inside
  it is shown or weighed.
- **The 30 days, before the deletion runs (Dec 9).** A file past its date
  shows staff no address (walkbook, walk sheets, console, inspector, export)
  and is neither sent for map points nor cut, even if the daily deletion is
  late. **Not yet the worker's phone:** the guard test keeps the worker's
  loader from reading anything of the file, its date included. Caden to
  decide: loosen that guard for the one date, or copy the date onto the
  walkbook (a schema change).

## Deliberately not taken

- **Support scores and "supporter / opposed" at the door** (DoorLine,
  Motion51). Recording a resident's political leaning is a different product
  from recording whether a door was worked; the poll feature is the place for
  an organization's own questions.
- **Leaderboards of canvassers** (DoorLine). CLAUDE.md rule 5: no worker score.
- **Showing party and vote history at the door** (Motion51). Imported columns
  never reach a worker's phone.
- **Limiting volunteers by voter fields** (CampaignKnock): same reason.
