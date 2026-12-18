"use client";

import { useRef, useState, useTransition } from "react";
import { foldAway } from "@/lib/fold";

/**
 * A one-time note with "Not now". Tapping it folds the note away at once; if the
 * phone is offline the server action fails quietly and the note comes back
 * next time, instead of the failure replacing Today with the error screen.
 */
export function DismissibleNote({
  action,
  title,
  children,
}: {
  action: () => Promise<void>;
  title: string;
  children: React.ReactNode;
}) {
  const [hidden, setHidden] = useState(false);
  const [, start] = useTransition();
  const box = useRef<HTMLElement>(null);
  /** The fold is playing: a second tap meanwhile does nothing. */
  const closing = useRef(false);
  if (hidden) return null;
  return (
    <section ref={box} className="card space-y-3" aria-label={title}>
      <p className="font-semibold text-fg">{title}</p>
      {children}
      <button
        type="button"
        className="btn-ghost btn-sm"
        onClick={() => {
          if (closing.current) return;
          closing.current = true;
          const folded = foldAway(box.current);
          void folded.then(() => setHidden(true));
          start(async () => {
            // Saved once the fold has played: the page's refresh that follows can't cut the note off halfway.
            await folded;
            try {
              await action();
            } catch {
              // Offline or a dropped connection: it shows again next time.
            }
          });
        }}
      >
        Not now
      </button>
    </section>
  );
}
