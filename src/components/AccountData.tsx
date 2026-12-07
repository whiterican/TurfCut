"use client";

import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { Download, UserX } from "lucide-react";
import { CLOSE_PHRASE, confirmed } from "@/lib/account-closure";
import { clearUser, memoryOnlyFor, subscribe, unsentCount } from "@/lib/offline-queue";
import { clearStopOutbox, subscribe as subscribeStops, unsentStops } from "@/lib/stop-outbox";

/**
 * "Your data" on Settings (M7): download everything, and close the account
 * in two steps. The blockers come from the server; the phone adds its own
 * unsynced entries so nothing recorded offline is lost.
 */
export function AccountData({ userId, problems }: { userId: string; problems: string[] }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string[] | null>(null);
  const router = useRouter();
  const unsyncedShift = useSyncExternalStore(subscribe, () => unsentCount(userId), () => 0);
  // Doors saved on a walkbook and not yet sent count too.
  const unsyncedStops = useSyncExternalStore(subscribeStops, () => unsentStops(userId), () => 0);
  const unsynced = unsyncedShift + unsyncedStops;
  const memoryOnly = useSyncExternalStore(subscribe, () => memoryOnlyFor(userId), () => false);
  const blockers = [
    ...problems,
    ...(unsynced
      ? [
          memoryOnly
            ? `${unsynced} field ${unsynced === 1 ? "entry is" : "entries are"} kept in this tab's memory only (the phone couldn't store ${unsynced === 1 ? "it" : "them"}). Open the shift with signal in this same tab and let it sync first.`
            : `${unsynced} field ${unsynced === 1 ? "entry hasn't" : "entries haven't"} synced from this phone. Open the shift with signal and let it sync first.`,
        ]
      : []),
  ];

  async function close() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/account/close", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirm: typed, unsyncedEntries: unsentCount(userId) + unsentStops(userId) }) });
      const data = (await res.json().catch(() => ({}))) as { problems?: string[]; error?: string };
      if (!res.ok) {
        setError(data.problems ?? [data.error ?? "Something went wrong. Try again."]);
        setBusy(false);
        return;
      }
      clearUser(userId);
      clearStopOutbox(userId);
      router.push("/login?closed=1");
      router.refresh();
    } catch {
      setError(["No connection. Try again with signal."]);
      setBusy(false);
    }
  }

  return (
    <>
    <section className="section">
      <h2 className="section-title">Your data</h2>
      <div className="card space-y-3">
        <p className="text-muted-sm">Everything Turfcut holds about you, as a ZIP of JSON and CSV files.</p>
        <a href="/api/account/export" className="btn-secondary btn-sm" download><Download aria-hidden className="btn-icon" />Download my data</a>
      </div>
    </section>
    {/* The danger zone (#114): last on the page, apart from everything else, under its own heading. */}
    <section className="section danger-zone">
      <h2 className="section-title">Close my account</h2>
      <div className="card space-y-3">
        <p className="text-muted-sm">
          Your login is removed and your name and phone become &ldquo;Former worker&rdquo;. Work, pay and consent records stay as recorded. Download your data first. Shifts you haven&apos;t started are cancelled and open applications withdrawn; that never counts as a no-show.
        </p>
        {blockers.length > 0 ? (
          <div className="space-y-1">
            <p className="text-sm font-semibold">Before you can close:</p>
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {blockers.map((b) => <li key={b}>{b}</li>)}
            </ul>
          </div>
        ) : !open ? (
          <button type="button" className="btn-secondary btn-sm" onClick={() => setOpen(true)}><UserX aria-hidden className="btn-icon" />Close my account…</button>
        ) : (
          <div className="space-y-3">
            <label className="block space-y-1.5">
              <span className="label">Type <span className="font-mono">{CLOSE_PHRASE}</span> to confirm</span>
              <input className="field" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} />
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-primary btn-sm" disabled={!confirmed(typed) || busy} onClick={close}><UserX aria-hidden className="btn-icon" />{busy ? "Closing…" : "Close my account for good"}</button>
              <button type="button" className="btn-ghost btn-sm" disabled={busy} onClick={() => { setOpen(false); setTyped(""); setError(null); }}>Keep my account</button>
            </div>
            {error && (
              <ul role="alert" className="text-danger-msg list-disc space-y-1 pl-5 text-sm">
                {error.map((b) => <li key={b}>{b}</li>)}
              </ul>
            )}
          </div>
        )}
      </div>
    </section>
    </>
  );
}
