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
    caches: {
      open: async (cacheName: string) => ({
        match: (key: string) => match(key, { cacheName }),
        put: (key: string, response: Response) => entries.set(cacheName + ":" + key, response),
        keys: () => [...entries.keys()].filter((key) => key.startsWith(cacheName + ":")).map((key) => ({ url: "https://test.example" + key.slice(cacheName.length + 1) })),
        delete: (key: { url: string }) => entries.delete(cacheName + ":" + new URL(key.url).pathname),
      }),
      delete: (cacheName: string) => {
        for (const key of entries.keys()) if (key.startsWith(cacheName + ":")) entries.delete(key);
      },
      match,
    },
    Response, URL, fetch, Date: { now: () => now },
  });

  const send = async (data: object) => {
    let task: Promise<unknown> | undefined;
    const postMessage = vi.fn();
    onMessage!({
      data,
      ports: [{ postMessage }],
      waitUntil: (pending) => { task = pending; },
    });
    await task;
    return postMessage.mock.calls.at(0)?.[0];
  };
  const status = (args: { user?: string; path?: string } = {}) => send({ type: "shift-brief-status", user: "worker-1", path, ...args });
  return { status, send, save, entries, match, fetch };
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

  it.each(["allowed list changed", "signed out and returned"])("does not confirm an in-flight cache read after the worker %s", async (change) => {
    const sw = serviceWorker();
    let began!: () => void;
    let release!: () => void;
    const started = new Promise<void>((resolve) => { began = resolve; });
    const held = new Promise<void>((resolve) => { release = resolve; });
    const original = sw.match.getMockImplementation()!;
    sw.match.mockImplementation(async (key, options) => {
      const found = await original(key, options);
      if (key === js) {
        began();
        await held;
      }
      return found;
    });
    const oldStatus = sw.status();
    await started;
    if (change === "signed out and returned") {
      await sw.send({ type: "forget" });
      await sw.send({ type: "save-pages", user: "worker-1", paths: [path] });
      sw.save();
    } else {
      await sw.send({ type: "save-pages", user: "worker-1", paths: [] });
    }
    release();
    expect(await oldStatus).toEqual({ saved: false });
    if (change === "signed out and returned") expect(await sw.status()).toEqual({ saved: true });
  });
});
