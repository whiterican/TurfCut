"use client";

import { useEffect } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

// Explicit window/download destinations stay native, just like modified clicks.
function browserOwnsLink(link: Element): boolean {
  const target = link.getAttribute("target");
  return link.hasAttribute("download") || (!!target && target.toLowerCase() !== "_self");
}

function rowLinks(rowHref: string) {
  return document.querySelectorAll<HTMLAnchorElement>(`[data-inspector-source] a[href^="${CSS.escape(rowHref)}/"]`);
}

function rowId(href: string, rowHref: string) {
  return href.slice(rowHref.length + 1).split(/[/?#]/)[0];
}

/**
 * Opens a row in the inspector instead of its own page, on screens wide
 * enough to show one (redesign §4.3: from 1280 beside the organization
 * rail). Rows stay ordinary links to their detail route, so without script,
 * or on a narrower screen, they open the full page as before.
 *
 * Focus: selecting a row moves it to the inspector's heading; Esc or Close
 * hands it back to the row. The inspector is a labelled region, not a modal,
 * so the list stays usable around it.
 */
export function InspectorSelect({ rowHref, minWidth = "80rem" }: { /** The detail route's prefix; a row link is `${rowHref}/${id}`. */ rowHref: string; minWidth?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const selected = params.get("selected");

  // Capture before Next Link handles plain clicks; modified clicks remain browser-owned.
  // Rows → inspector, on wide screens only.
  useEffect(() => {
    const onClick = (ev: MouseEvent) => {
      if (ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
      if (!window.matchMedia(`(min-width: ${minWidth})`).matches) return;
      const a = (ev.target as Element | null)?.closest?.("a[href]");
      const href = a?.getAttribute("href") ?? "";
      if (!a?.closest("[data-inspector-source]") || !href.startsWith(`${rowHref}/`)) return;
      if (browserOwnsLink(a)) return;
      const id = rowId(href, rowHref);
      if (!id) return;
      ev.preventDefault();
      const next = new URLSearchParams(params.toString());
      next.set("selected", id);
      router.replace(`${pathname}?${next}`, { scroll: false });
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [rowHref, minWidth, params, pathname, router]);

  // A newly selected row: focus the inspector's heading, and mark the row that is open (again
  // whenever the table re-renders its rows, e.g. on a sort).
  useEffect(() => {
    if (selected) document.getElementById("inspector-heading")?.focus();
    const mark = () =>
      rowLinks(rowHref).forEach((a) => {
        const open = !!selected && rowId(a.getAttribute("href")!, rowHref) === selected;
        if (open && a.getAttribute("aria-current") !== "true") a.setAttribute("aria-current", "true");
        else if (!open && a.hasAttribute("aria-current")) a.removeAttribute("aria-current");
      });
    mark();
    const source = document.querySelector("[data-inspector-source]");
    const watch = source && new MutationObserver(mark);
    watch?.observe(source!, { childList: true, subtree: true });
    return () => watch?.disconnect();
  }, [selected, rowHref]);

  // Esc or Close: back to the list, focus on the row that was open.
  useEffect(() => {
    if (!selected) return;
    const back = () => {
      const next = new URLSearchParams(params.toString());
      next.delete("selected");
      router.replace(next.size ? `${pathname}?${next}` : pathname, { scroll: false });
      requestAnimationFrame(() => {
        const row = Array.from(rowLinks(rowHref)).find((a) => rowId(a.getAttribute("href")!, rowHref) === selected);
        row?.focus();
      });
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape" || ev.defaultPrevented) return;
      const t = ev.target as Element | null;
      if (!t?.closest?.("[data-inspector]")) return;
      // Esc in a field or an open disclosure belongs to it (a half-typed note is never thrown away).
      if (t.closest("input, textarea, select, [contenteditable]:not([contenteditable='false']), details[open], dialog[open]")) return;
      back();
    };
    const onClose = (ev: MouseEvent) => {
      if (ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
      const close = (ev.target as Element | null)?.closest?.("[data-inspector-close]");
      if (!close || (close.matches("a[href]") && browserOwnsLink(close))) return;
      ev.preventDefault();
      back();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("click", onClose, true);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("click", onClose, true);
    };
  }, [selected, params, pathname, router, rowHref]);

  return null;
}
