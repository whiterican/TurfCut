import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireArea } from "@/lib/employer-session";
import { UUID_RE } from "@/lib/jobs";
import { BOOKS_PER_PAGE } from "@/lib/walkbooks";
import { loadJobWalkbooks, loadWalkbookForStaff, purgeExpiredForOrg } from "@/lib/walkbooks-data";
import { ReadingPage } from "@/components/layout/Page";
import { Masthead } from "@/components/Masthead";
import { PrintButton } from "@/components/PrintButton";
import { WalkbookStops } from "@/components/WalkbookStops";

/** The purge, the job's list and a page of books: the same minute the walkbooks list has. */
export const maxDuration = 60;

/** As many books as the walkbooks list shows on one of its pages: one print job, and one request's worth of reading. */
const PAGE_SIZE = BOOKS_PER_PAGE;
/** Books read at once. The database pool is three connections wide; a page of 25 read all at once would queue behind itself and starve a write. */
const AT_ONCE = 2;

/**
 * A job's walk sheets, one walkbook after another, each starting a new sheet of paper: the paper backup for a
 * day with no signal, printed in one go. The same people who can open each walkbook can open this; nothing is
 * shown here that a walkbook's own page doesn't show.
 */
export default async function PrintWalkbooksPage({ params, searchParams }: { params: Promise<{ jobId: string }>; searchParams: Promise<{ page?: string }> }) {
  const { jobId } = await params;
  const { page: pageRaw } = await searchParams;
  if (!UUID_RE.test(jobId)) notFound();
  const session = await requireArea("field", "read");
  // A file past its 30 days is deleted now if it can be; either way a walkbook past its file's date shows no address (loadWalkbookForStaff).
  await purgeExpiredForOrg(session.orgId);
  const data = await loadJobWalkbooks(session.orgId, jobId);
  if (!data || data.books.length === 0) notFound();
  const pages = Math.max(1, Math.ceil(data.books.length / PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, /^\d{1,6}$/.test(pageRaw ?? "") ? Number(pageRaw) : 1));
  const shown = data.books.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const loaded: Array<Awaited<ReturnType<typeof loadWalkbookForStaff>>> = [];
  for (let i = 0; i < shown.length; i += AT_ONCE) loaded.push(...(await Promise.all(shown.slice(i, i + AT_ONCE).map((b) => loadWalkbookForStaff(session.orgId, b.id)))));
  const all = loaded.filter((b) => b !== null);
  // A book whose addresses are deleted has nothing to walk from: no sheet of "Stop 4, address deleted".
  const books = all.filter((b) => b.stops.some((s) => !s.purged));
  const gone = all.length - books.length;
  const holderOf = new Map(shown.map((b) => [b.id, b.holder?.stillHired ? b.holder.name : null]));

  return (
    <ReadingPage
      org
      head={
        <Masthead eyebrow={data.job.title} title="Walk sheets">
          <Link transitionTypes={["nav-back"]} href={`/jobs/${jobId}/walkbooks${page > 1 ? `?page=${page}` : ""}`} className="btn-ghost no-print">
            <ChevronLeft aria-hidden className="size-4 shrink-0" />
            Walkbooks
          </Link>
          {books.length > 0 && <PrintButton label={pages > 1 ? `Print books ${books[0].number}–${books[books.length - 1].number}` : "Print all"} />}
        </Masthead>
      }
    >
      {pages > 1 && (
        <nav aria-label="Walk sheet pages" className="no-print flex items-center justify-between gap-3">
          {page > 1 ? <Link href={`/jobs/${jobId}/walkbooks/print?page=${page - 1}`} className="btn-secondary">Earlier books</Link> : <span />}
          <span className="text-muted-sm">Page {page} of {pages}</span>
          {page < pages ? <Link href={`/jobs/${jobId}/walkbooks/print?page=${page + 1}`} className="btn-secondary">Later books</Link> : <span />}
        </nav>
      )}
      {gone > 0 && (
        <p className="text-muted-sm no-print">
          {gone === 1 ? "1 book has" : `${gone} books have`} no sheet: {gone === 1 ? "its" : "their"} addresses are deleted.
        </p>
      )}
      {books.map((b) => (
        <section key={b.id} className="section walk-book">
          <div className="space-y-0.5">
            <h2 className="section-title">{b.name}</h2>
            <p className="text-muted-sm">
              {b.stops.length} {b.stops.length === 1 ? "stop" : "stops"}
              {holderOf.get(b.id) ? ` · with ${holderOf.get(b.id)}` : ""}
            </p>
          </div>
          <WalkbookStops stops={b.stops} />
        </section>
      ))}
    </ReadingPage>
  );
}
