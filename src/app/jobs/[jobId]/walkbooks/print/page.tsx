import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireArea } from "@/lib/employer-session";
import { UUID_RE } from "@/lib/jobs";
import { loadJobWalkbooks, loadWalkbookForStaff } from "@/lib/walkbooks-data";
import { ReadingPage } from "@/components/layout/Page";
import { Masthead } from "@/components/Masthead";
import { PrintButton } from "@/components/PrintButton";
import { WalkbookStops } from "@/components/WalkbookStops";

/** As many books as the walkbooks list shows on one of its pages: one print job, and one request's worth of reading. */
const PAGE_SIZE = 25;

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
  const data = await loadJobWalkbooks(session.orgId, jobId);
  if (!data || data.books.length === 0) notFound();
  const pages = Math.max(1, Math.ceil(data.books.length / PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, /^\d{1,6}$/.test(pageRaw ?? "") ? Number(pageRaw) : 1));
  const shown = data.books.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const books = (await Promise.all(shown.map((b) => loadWalkbookForStaff(session.orgId, b.id)))).filter((b) => b !== null);
  const holderOf = new Map(shown.map((b) => [b.id, b.holder?.name ?? null]));

  return (
    <ReadingPage
      org
      head={
        <Masthead eyebrow={data.job.title} title="Walk sheets">
          <Link transitionTypes={["nav-back"]} href={`/jobs/${jobId}/walkbooks${page > 1 ? `?page=${page}` : ""}`} className="btn-ghost no-print">
            <ChevronLeft aria-hidden className="size-4 shrink-0" />
            Walkbooks
          </Link>
          <PrintButton label={pages > 1 ? `Print books ${shown[0].number}–${shown[shown.length - 1].number}` : "Print all"} />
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
