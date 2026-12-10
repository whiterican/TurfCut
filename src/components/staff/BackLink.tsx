import Link from "next/link";
import { ChevronLeft } from "lucide-react";

/** The way back from a page one level down (a job's hiring to the Pipeline): the masthead's `back` slot, one look everywhere. */
export function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="btn-ghost btn-sm -ms-3">
      <ChevronLeft aria-hidden className="size-4 shrink-0" />
      {children}
    </Link>
  );
}
