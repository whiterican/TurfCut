import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { HiringTabs } from "./HiringTabs";
import { BackLink } from "./BackLink";

const JOB = "00000000-0000-0000-0000-000000000abc";

describe("one job's workspace navigation", () => {
  it("is one segmented control named for the job: the job page, then applicants, matches and invites", () => {
    const html = renderToStaticMarkup(<HiringTabs jobId={JOB} current="applicants" counts={{ applicants: 4, invites: 0, matches: 2 }} />);
    expect(html).toMatch(/<nav aria-label="This job" class="segmented segmented-nav">/);
    const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
    expect(hrefs).toEqual([`/jobs/${JOB}`, `/hiring/${JOB}/applicants`, `/hiring/${JOB}/matches`, `/hiring/${JOB}/invites`]);
    // What a screen reader reads is the text with the tags removed and nothing added: a real space before each count.
    const words = [...html.matchAll(/<a [^>]*>(.*?)<\/a>/g)].map((m) => m[1].replace(/<[^>]+>/g, ""));
    expect(words).toEqual(["Job", "Applicants 4", "Matches 2", "Invites 0"]);
    expect(html).toMatch(/Applicants <span class="segmented-count">4<\/span>/);
    expect(html).toMatch(/Invites <span class="segmented-count">0<\/span>/);
  });

  it("marks only the current page, and the job page's segment has no count", () => {
    for (const current of ["job", "applicants", "matches", "invites"] as const) {
      const html = renderToStaticMarkup(<HiringTabs jobId={JOB} current={current} counts={{ applicants: 1, invites: 1, matches: 1 }} />);
      expect(html.match(/aria-current="page"/g)).toHaveLength(1);
      expect(html).toMatch(new RegExp(`aria-current="page"[^>]*>${current === "job" ? "Job" : current[0].toUpperCase() + current.slice(1)}`));
    }
    const html = renderToStaticMarkup(<HiringTabs jobId={JOB} current="job" counts={{ applicants: 1, invites: 1 }} />);
    expect(html.match(/segmented-count/g)).toHaveLength(2); // applicants and invites; matches not counted here, the job has none
    expect(html).not.toMatch(/Job<span/);
  });

  it("the way back is one link with a decorative arrow", () => {
    const html = renderToStaticMarkup(<BackLink href="/hiring">Pipeline</BackLink>);
    expect(html).toMatch(/<a class="btn-ghost btn-sm -ms-3" href="\/hiring">/);
    expect(html).toMatch(/aria-hidden="true"/);
    expect(html).toMatch(/Pipeline<\/a>$/);
  });
});
