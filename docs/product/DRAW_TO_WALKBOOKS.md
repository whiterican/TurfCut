# Draw-to-walkbooks: hiring-side product and delivery plan

Status: founder-requested direction, draft for review. No live data connection, schema change, or production use authorized by this document. Builds on [Field ideas and Census](FIELD_IDEAS_AND_CENSUS.md) and [Walkbooks](WALKBOOKS.md).

## Goal

A hiring-side organizer starts on the job, not on an import form: **Draw turf → Load doors → Filter → Preview cuts → Create walkbooks → Assign**. No spreadsheet for a covered area. Staff can trim, split, merge or exclude a draft book before creating it. Workers go to the stops; they do not need access to the source list.

Keep the real distinction visible: **estimated housing units**, **addressed doors**, and **doors eligible for the selected filters** are three different numbers. Never convert an estimated housing count, a building outline, or an unverified address range into a navigable stop.

## One screen, two decisions

1. Under Hiring → Job → Walkbooks, make **Build from map** a primary entry; keep **Use a file** as fallback. Start at the job's map area if one exists. Draw/edit a polygon, show Census housing estimate when available, then use **Load doors** to pull address coverage for the polygon. Do not query while the organizer is dragging.
2. Preview address pins, grouped apartments and any missing coverage. In an authorized political workspace, show eligible registration filters and live counts. In all workspaces, show usable building type/unit and prior-outreach filters when known. Never silently narrow the map to the displayed pin sample; counts and proposed book membership come from the full server result.
3. Default to a configurable target of 60 doors (the current cut default), then preview contiguous color-coded books with door count and estimated walking time. Make split, merge, and exclude reversible in the preview. Use actual street layout and safe crossings when routing data is available; do not draw a route through fences, highways, rivers or other unmapped links just to balance counts.
4. **Create N walkbooks** writes once, after preview. Revalidate eligibility, source edition and job membership; refuse or reprompt when a concurrent cut changed the result. Draft books are not handed to a worker automatically. Reuse current map, walk sheet, assignment, and edit flows.

## Data sources: never infer one layer from another

| Layer | Purpose | Rule |
|---|---|---|
| Census TIGER / 2020 housing counts; optional ACS housing summaries | Block and block-group planning context and area-size estimates | Aggregate only. A polygon slicing through a Census block does not have an official exact housing count. Keep year, geography, and estimate method visible. No resident demographics or political proxies for selecting doors. |
| Licensed local address points, with Overture Addresses as a pilot candidate; existing Overture building outlines | Real mappable street addresses, optional units and building types | Validate source-by-source coverage, license and accuracy. A building outline alone is not a door; treat missing units and unverified residential classification as unknown rather than guessing. |
| Jurisdiction-approved, authorized voter data | Registration filters, on political jobs only and only for staff with the appropriate permission | Census does not collect party affiliation. Never infer registration from demographics, precinct results, surname, location, or a failed match. Public access does not establish permitted app use, redistribution, or retention. No credentials, phones, names, DOB, or vote history are needed for the v1 filter. |

For a future approved party source, staff filters are **Republican, Democrat, Unaffiliated, Other party, Mixed household, Unknown** (all doors by default). Political labels are recorded registration from the source, not political views or predictions. Unknown includes missing affiliation, unavailable source data, and ambiguous matches. Use internal reason codes to distinguish them; when an entire source is unavailable, explain that separately instead of presenting a lopsided party count. Unaffiliated is an explicit source value, not a failed match. A door with multiple known registration categories remains Mixed, not arbitrarily labeled by the first record. If a future “any registered at this door” filter is added, show overlap transparently and never allocate the same door twice. Match only exact, normalized residential addresses with a verified unit where relevant; do not spread a building-level result to its apartments. Never surface protected records or enrichment to workers, payroll, worker matching, client-side telemetry, exports, or shared caches. Staff-only filtering must pass a separate permissions and retention review before using live data.

Colorado is a candidate to validate, not an approved place to ingest data: Boulder County publicly documents source fields and excludes confidential voters. Check actual provider/state terms and downstream uses before activating any jurisdiction. Start with synthetic data for registration cases; never scrape voter lookup or buy/request a voter file on the strength of this plan.

## What already ships; what to build

- Existing: Hiring job walkbooks cut an uploaded file against a drawn polygon; imports can add map points with the Census Geocoder; Field can estimate housing counts in a drawing and count already-covered doors. Cut handles duplicates and locks imports and jobs. The map already renders Overture buildings. **None of these provides a no-upload address source.**
- **Slice A: read-only exact preview for the existing draw-and-cut.** Add a count / number of books after a valid polygon is drawn on the hiring-side cut form. Use the same scoped, non-expired, unassigned set and geometry as the final cut, not the map's 1,500 rendered points. Reuse the existing cut and do not change policy or storage. Server must validate job, role, file, shape and limits; a failed or stale preview must never become a full-file cut.
- **Slice B: no-upload, one-area address pilot.** Benchmark a checked local address extract and Overture Addresses against an authoritative reference sample, including apartment-heavy and lower-density blocks. Put a bounded, spatially indexed, licensed snapshot behind a server-side provider interface; query the bounding box then apply the exact polygon. Keep household/registration data out. Preview zero, incomplete, and outage states distinctly. Generate no books without a second explicit action.
- **Slice C: draft routes and create.** Reuse Walkbook order, same-job deduplication, lock/numbering, assignment checks and existing database lifecycle when possible. If a new data model, dependency, or retention policy is needed, stop for explicit approval before implementation. Test deterministic same-input output, unique unit/door keys, double-submit and concurrent-cut behavior, bounded source queries and result sizes, and non-crossing/contiguous cuts on synthetic fixture streets.
- **Slice D: authorized registration filters.** Separate state/legal, source contract, schema if needed, and access/privacy review. No production ingestion or expansion of reads of the legacy import's raw voter columns in the address pilot. Require tenant and role isolation, approved purpose, source dates and licensing, protected-address suppression, deletion/expiry propagation, and coverage-quality tests. On no source, still let a staff organizer build unfiltered address walkbooks.

## What it means to beat the benchmarks

SalesRabbit documents lasso selection and live map filters. i360 documents walkbooks, route navigation, and permission-gated voter data. Treat those as product behaviors, not proof of speed. Measure this workflow against the current TurfCut upload/cut flow and, if authorized access is available, on like-for-like competitor turf. Record median and p95 time from draw complete to preview, time/clicks to create and assign, usable address/unit coverage, duplicate or out-of-polygon rate, per-book size balance, estimated walk distance, and edit time. Initial targets to validate, not measured results: preview under 2 seconds p95 on a warm supported neighborhood snapshot; zero duplicates/outside stops; no spreadsheet and no more than two intentional actions after drawing to create a default cut (Load doors, Create). Test phone and desktop, narrow polygons, boundary points, all-unknown party, mixed apartments, missing coordinates, partial data, permission/expiry changes, redraw and retry.

## Primary references

- [Census on political party affiliation](https://www.census.gov/help/topics/faq.what-information-does-the-census-bureau-provide-on-us-elections.html)
- [Census geocoder API and address range methodology](https://geocoding.geo.census.gov/geocoder/Geocoding_Services_API.html)
- [Census ACS 5-year estimates and geographic coverage](https://www.census.gov/data/developers/data-sets/acs-5year.html)
- [Overture Addresses coverage and source license guide](https://docs.overturemaps.org/guides/addresses/)
- [Boulder County election data access and example fields](https://bouldercounty.gov/elections/maps-and-data/data-access/)
- [SalesRabbit lasso and map controls](https://help.salesrabbit.com/hc/en-us/articles/360003652093-3-SalesHub-Mobile-App)
- [i360 grassroots routes and walkbooks](https://www.i-360.com/political-products/i360-grassroots/) and [permission-based contact fields](https://help.grassroots.i-360.com/en/articles/15263610-view-contact-details-in-apps-extended-data)
