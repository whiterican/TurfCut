import { duration } from "@/lib/motion";

/**
 * Folds a box away before it is removed: its height, padding and margins close
 * up and it fades, so what's below slides up instead of jumping (app-wide
 * motion, Dec 18). Leaving is quicker than arriving (--dur-base, --ease-in).
 * Resolves when done, at once under "Less motion" or where the browser can't
 * animate; the caller then removes the box as it always did.
 */
export function foldAway(el: HTMLElement | null): Promise<void> {
  const ms = duration("base");
  if (!el || !ms || typeof el.animate !== "function") return Promise.resolve();
  const easing = getComputedStyle(el).getPropertyValue("--ease-in").trim() || undefined;
  el.style.overflow = "hidden";
  el.inert = true;
  const fold = el.animate(
    [
      { height: `${el.offsetHeight}px`, opacity: 1 },
      { height: "0px", opacity: 0, paddingTop: "0px", paddingBottom: "0px", marginTop: "0px", marginBottom: "0px", borderTopWidth: "0px", borderBottomWidth: "0px" },
    ],
    { duration: ms, easing, fill: "forwards" },
  );
  return fold.finished.then(
    () => undefined,
    () => undefined,
  );
}
