import Link from "next/link";

/**
 * One job's workspace (C3): the job itself, then who applied, who was
 * suggested and who was invited. Applicants, Matches and Invites stay apart:
 * suggested workers are never mixed into the people who applied. One
 * segmented control on every one of these pages, so they read as one place
 * (the Pipeline's rows link into it, and its first segment is the way to the
 * job page, where there used to be a pill beside the title).
 */
export function HiringTabs({
  jobId,
  current,
  counts,
}: {
  jobId: string;
  current: "job" | "applicants" | "matches" | "invites";
  counts: { applicants: number; invites: number; matches?: number };
}) {
  const tabs = [
    { key: "job" as const, label: "Job", href: `/jobs/${jobId}`, n: undefined },
    { key: "applicants" as const, label: "Applicants", href: `/hiring/${jobId}/applicants`, n: counts.applicants },
    { key: "matches" as const, label: "Matches", href: `/hiring/${jobId}/matches`, n: counts.matches },
    { key: "invites" as const, label: "Invites", href: `/hiring/${jobId}/invites`, n: counts.invites },
  ];
  return (
    <nav aria-label="This job" className="segmented segmented-nav">
      {tabs.map((t) => (
        <Link key={t.key} href={t.href} aria-current={t.key === current ? "page" : undefined}>
          {t.label}
          {/* A real space, not only a CSS gap: a screen reader reads "Applicants 4", not "Applicants4". */}
          {t.n !== undefined && <>{" "}<span className="segmented-count">{t.n}</span></>}
        </Link>
      ))}
    </nav>
  );
}
