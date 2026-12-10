import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";

const source = readFileSync(join(__dirname, "../../public/sw.js"), "utf8");
const path = "/shifts/87a90951-568c-4a53-b34f-2d6cd83e31b0";
const js = "/_next/static/chunks/shift.js";
const css = "/_next/static/chunks/shift.css";
const now = 1_000_000_000;
const html = '<script src="' + js + '"></script><link href="' + css + '">';

type WorkerMessage = { data: object; ports: { postMessage: (reply: unknown) => void }[]; waitUntil: (task: Promise<unknown>) => void };

function serviceWorker() {
  const entries = new Map<string, Response>([
    ["turfcut-meta-v1:/__state", Response.json({ user: "worker-1", allowed: [path] })],
    ["turfcut-static-v1:" + js, new Response("script")],
    ["turfcut-static-v1:" + css, new Response("style")],
  ]);
  const save = (at = now, body = html) => entries.set("turfcut-pages-v3:" + path, new Response(body, { headers: { "x-turfcut-saved-at": String(at) } }));
  save();
  let onMessage: ((e: WorkerMessage) => void) | undefined;
  const fetch = vi.fn(() => { throw new Error("Status should never go to the network"); });
  const match = vi.fn(async (key: string, { cacheName }: { cacheName: string }) => entries.get(cacheName + ":" + key)?.clone());
  vm.runInNewContext(source, {
    self: {
      location: { origin: "https://test.example" },
      addEventListener: (event: string, cb: (e: WorkerMessage) => void) => { if (event === "message") onMessage = cb; },
    },
    caches: { open: async (cacheName: string) => ({ match: (key: string) => match(key, { cacheName }) }), match },
    Response, URL, fetch, Date: { now: () => now },
  });

  const status = async (args: { user?: string; path?: string } = {}) => {
    let task: Promise<unknown> | undefined;
    const postMessage = vi.fn();
    onMessage!({
      data: { type: "shift-brief-status", user: "worker-1", path, ...args },
      ports: [{ postMessage }],
      waitUntil: (pending) => { task = pending; },
    });
    await task;
    return postMessage.mock.calls.at(0)?.[0];
  };
  return { status, save, entries, match, fetch };
}

describe("offline shift brief status", () => {
  it("confirms only a fresh saved page and its build files, without a network request", async () => {
    const sw = serviceWorker();
    expect(await sw.status()).toEqual({ saved: true });
    expect(sw.fetch).not.toHaveBeenCalled();
  });

  it("does not confirm missing, expired, or incomplete copies", async () => {
    const sw = serviceWorker();
    sw.save(now - 72 * 3_600_000 - 1);
    expect(await sw.status()).toEqual({ saved: false });
    sw.entries.delete("turfcut-pages-v3:" + path);
    expect(await sw.status()).toEqual({ saved: false });
    sw.save(now, "<p>Missing build assets</p>");
    expect(await sw.status()).toEqual({ saved: false });
    sw.save();
    sw.entries.delete("turfcut-static-v1:" + css);
    expect(await sw.status()).toEqual({ saved: false });
    sw.entries.set("turfcut-static-v1:" + css, new Response("offline", { status: 503 }));
    expect(await sw.status()).toEqual({ saved: false });
    sw.entries.set("turfcut-static-v1:" + css, new Response("style"));
    expect(await sw.status()).toEqual({ saved: true });
  });

  it("does not confirm a cached page for someone else or outside the allowed shifts", async () => {
    const sw = serviceWorker();
    expect(await sw.status({ user: "worker-2" })).toEqual({ saved: false });
    expect(sw.match).not.toHaveBeenCalledWith(path, expect.anything());
    const another = serviceWorker();
    another.entries.set("turfcut-meta-v1:/__state", Response.json({ user: "worker-1", allowed: [] }));
    expect(await another.status()).toEqual({ saved: false });
    expect(await another.status({ path: "/dashboard" })).toBeUndefined();
  });

  it("reports no confirmation if browser storage refuses the read", async () => {
    const sw = serviceWorker();
    sw.match.mockRejectedValue(new Error("Blocked storage"));
    expect(await sw.status()).toEqual({ saved: false });
  });
});
