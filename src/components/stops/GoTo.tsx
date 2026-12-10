"use client";

import { useState } from "react";
import { Check, Copy, Navigation } from "lucide-react";
import { Sheet } from "@/components/Sheet";
import { appleMapsUrl, googleMapsUrl } from "@/lib/directions";

/**
 * A door's way out of the app: drive there with Apple Maps or Google Maps, or copy the address. Nothing is sent
 * anywhere until one is tapped, and Turfcut never learns which.
 */
export function GoTo({ stopNumber, street, place, destination }: { stopNumber: number; street: string; place: string; /** Street and place without the unit: what a maps app can find. */ destination: string }) {
  const [copied, setCopied] = useState(false);
  const full = `${street}, ${place}`;
  async function copy() {
    try {
      await navigator.clipboard.writeText(full);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // No clipboard here (an old browser, or permission refused): the address above can still be pressed and copied.
      setCopied(false);
    }
  }
  return (
    <Sheet
      label={`Stop ${stopNumber}`}
      trigger={
        <>
          <Navigation aria-hidden className="size-5" />
          <span className="sr-only">Go to stop {stopNumber}, {street}</span>
        </>
      }
      triggerClassName="no-print grid size-11 shrink-0 place-items-center rounded-full text-link hover:bg-surface-2 focus-visible:outline-2"
    >
      <div className="space-y-3">
        <p className="select-text">
          <span className="block text-lg font-bold text-fg">{street}</span>
          <span className="block text-muted">{place}</span>
        </p>
        <div className="grid gap-2">
          <a href={appleMapsUrl(destination)} target="_blank" rel="noopener noreferrer" className="btn-primary justify-center">
            Apple Maps
          </a>
          <a href={googleMapsUrl(destination)} target="_blank" rel="noopener noreferrer" className="btn-secondary justify-center">
            Google Maps
          </a>
          <button type="button" onClick={copy} className="btn-secondary justify-center">
            {copied ? <Check aria-hidden className="btn-icon" /> : <Copy aria-hidden className="btn-icon" />}
            <span aria-live="polite">{copied ? "Copied" : "Copy address"}</span>
          </button>
        </div>
      </div>
    </Sheet>
  );
}
