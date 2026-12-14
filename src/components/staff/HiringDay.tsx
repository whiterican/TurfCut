"use client";

import { useSyncExternalStore } from "react";

const noop = () => () => {};

/** Date block uses the same viewer time zone as LocalTime on the lead card. */
export function HiringDay({ iso }: { iso: string }) {
  const local = useSyncExternalStore(noop, () => true, () => false);
  const date = new Date(iso);
  const zone = local ? undefined : "UTC";
  const month = date.toLocaleDateString("en-US", { month: "short", timeZone: zone });
  const day = date.toLocaleDateString("en-US", { day: "numeric", timeZone: zone });
  return (
    <time dateTime={iso}>
      <span className="sr-only">{date.toLocaleDateString("en-US", { dateStyle: "full", timeZone: zone })}</span>
      <span aria-hidden>{month}</span><strong aria-hidden>{day}</strong>
    </time>
  );
}
