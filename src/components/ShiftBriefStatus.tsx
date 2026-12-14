"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

function check(worker: ServiceWorker, user: string, path: string): Promise<boolean> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const finish = (saved: boolean) => {
      clearTimeout(timer);
      channel.port1.close();
      resolve(saved);
    };
    const timer = setTimeout(() => finish(false), 1800);
    channel.port1.onmessage = ({ data }) => finish(data?.saved === true);
    try {
      worker.postMessage({ type: "shift-brief-status", user, path }, [channel.port2]);
    } catch {
      channel.port2.close();
      finish(false);
    }
  });
}

/** This confirms the shift page, not live maps, walkbooks, or whether entries synced. */
export function ShiftBriefStatus({ userId, shiftId }: { userId: string; shiftId: string }) {
  // A route change must never inherit a result from the previous worker or shift.
  const key = `${userId}:${shiftId}`;
  const [result, setResult] = useState<{ key: string; saved: boolean } | null>(null);
  const saved = result?.key === key ? result.saved : null;

  useEffect(() => {
    const serviceWorker = navigator.serviceWorker;
    let request = 0;
    let timer: ReturnType<typeof setTimeout>;
    let warmup = 0;
    const update = async () => {
      clearTimeout(timer);
      const version = ++request;
      if (document.hidden) return;
      const worker = serviceWorker?.controller;
      const ready = worker && typeof MessageChannel !== "undefined" ? await check(worker, userId, `/shifts/${shiftId}`) : false;
      if (version !== request) return;
      const confirmed = ready && worker === serviceWorker?.controller;
      setResult({ key, saved: confirmed });
      // The worker may still be downloading the brief on first arrival.
      if (serviceWorker) timer = setTimeout(update, !confirmed && warmup++ < 5 ? 1500 : 30_000);
    };
    const resume = () => {
      warmup = 0;
      void update();
    };
    void update();
    serviceWorker?.addEventListener("controllerchange", resume);
    window.addEventListener("online", resume);
    window.addEventListener("offline", resume);
    window.addEventListener("pageshow", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      ++request;
      clearTimeout(timer);
      serviceWorker?.removeEventListener("controllerchange", resume);
      window.removeEventListener("online", resume);
      window.removeEventListener("offline", resume);
      window.removeEventListener("pageshow", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [key, shiftId, userId]);

  return (
    <div className="text-muted-sm">
      <p role="status">
        {saved === null ? "Checking offline brief…" : saved ? "Shift brief saved on this device." : "Offline brief not confirmed on this device."}
      </p>
      {saved === true ? (
        <p>Live maps and walkbooks may still need a connection.</p>
      ) : saved === false ? (
        <p>Open <Link href="/shifts" className="link">My schedule</Link> with a connection to save upcoming briefs.</p>
      ) : null}
    </div>
  );
}
