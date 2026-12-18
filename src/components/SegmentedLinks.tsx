"use client";

import Link from "next/link";
import { useLayoutEffect, useRef } from "react";

/** Which segment each switch (by its label) last showed on this page load: where its tile starts from next time. */
const lastAt = new Map<string, number>();

/**
 * The concept's segmented control (#111, screen 4): links on a Muted track,
 * the current one an Eggplant segment with white type. Each segment is a real
 * URL, so the choice survives Back and refresh. The current tile slides from
 * the segment shown last to the new one (.segmented-lens), whether the page
 * kept the switch on screen or drew it afresh: it starts where it was, then
 * moves, before the screen is painted.
 */
export function SegmentedLinks({ label, items }: { label: string; items: Array<{ label: string; href: string; current: boolean }> }) {
  const at = items.findIndex((i) => i.current);
  const nav = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const prev = lastAt.get(label);
    lastAt.set(label, at);
    const el = nav.current;
    if (!el || at < 0 || prev === undefined || prev < 0 || prev === at) return;
    el.style.setProperty("--seg", String(prev));
    void el.offsetWidth; // the tile stands at the old segment first
    el.style.setProperty("--seg", String(at));
  }, [label, at]);
  const lens = at >= 0 ? { className: "segmented segmented-lens", style: { "--seg": at, "--segs": items.length } as React.CSSProperties } : { className: "segmented" };
  return (
    <nav ref={nav} aria-label={label} {...lens}>
      {items.map((i) => (
        <Link key={i.href} href={i.href} scroll={false} aria-current={i.current ? "page" : undefined}>
          {i.label}
        </Link>
      ))}
    </nav>
  );
}
