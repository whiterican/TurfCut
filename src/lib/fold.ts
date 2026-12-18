import { duration } from "@/lib/motion";

/**
 * Folds a box away before it is removed: its height, padding and margins close
 * up and it fades, so what's below slides up instead of jumping (app-wide
 * motion, Dec 18). Leaving is quicker than arriving (--dur-base, --ease-in).
 * In a flex or grid column the gap after it closes too (a negative bottom
 * margin as wide as the gap), or the boxes below would still jump by that
 * much when it goes. Resolves when done, at once under "Less motion" or where
 * the browser can't animate; the caller then removes the box as it always did.
 * It is inert while it folds: focus inside it falls to the page, as it would
 * when the box is removed, so a caller that has somewhere better puts it there.
 */
export function foldAway(el: HTMLElement | null): Promise<void> {
  const ms = duration("base");
  if (!el || !ms || typeof el.animate !== "function") return Promise.resolve();
  const easing = getComputedStyle(el).getPropertyValue("--ease-in").trim() || undefined;
  let gapAfter = 0;
  if (el.parentElement && el.nextElementSibling) {
    const parent = getComputedStyle(el.parentElement);
    if (/flex|grid/.test(parent.display)) gapAfter = parseFloat(parent.rowGap) || 0;
  }
  el.style.overflow = "hidden";
  // Neither a tap nor the keyboard reaches a box on its way out.
  el.style.pointerEvents = "none";
  el.inert = true;
  const fold = el.animate(
    [
      { height: `${el.offsetHeight}px`, opacity: 1 },
      { height: "0px", opacity: 0, paddingTop: "0px", paddingBottom: "0px", marginTop: "0px", marginBottom: `${-gapAfter}px`, borderTopWidth: "0px", borderBottomWidth: "0px" },
    ],
    { duration: ms, easing, fill: "forwards" },
  );
  return fold.finished.then(
    () => undefined,
    () => undefined,
  );
}

/**
 * The opposite: a box that has just appeared opens out from nothing to its
 * own height and fades in, so what's below moves down instead of jumping.
 * Arriving eases out over --dur-base. Nothing at all under "Less motion".
 * Resolves once it has opened (at once when nothing moves), for a caller that
 * must measure the box at its full height, such as to scroll it into view.
 */
export function unfold(el: HTMLElement | null): Promise<void> {
  const ms = duration("base");
  if (!el || !ms || typeof el.animate !== "function") return Promise.resolve();
  const easing = getComputedStyle(el).getPropertyValue("--ease-out").trim() || undefined;
  const open = el.animate(
    [
      { height: "0px", opacity: 0, overflow: "hidden" },
      { height: `${el.offsetHeight}px`, opacity: 1, overflow: "hidden" },
    ],
    { duration: ms, easing },
  );
  // Nothing held once it has opened: the box grows and shrinks with its own content again.
  return open.finished.then(
    () => undefined,
    () => undefined,
  );
}
