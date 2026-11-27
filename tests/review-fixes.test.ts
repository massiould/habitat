import "fake-indexeddb/auto";
import { beforeEach, expect, test, vi } from "vitest";
import pkg from "../package.json";
import { PhotoQueue, PermanentUploadError, watchQueue, type QueueItem } from "@/components/PhotoQueue";
import { COMPRESS_OPTIONS } from "@/lib/inventory/photos";
import { recordSignature } from "@/lib/signing";
import { db } from "@/lib/db";
import { resetDb } from "./helpers";

const item = (id: string): QueueItem => ({ localId: id, inventoryId: "i", sectionKey: "wc", phase: "ENTREE", blob: new Blob(["x"]), takenAt: new Date().toISOString() });

test("watchQueue notifies on enqueue while subscribed, and stops after unsubscribe", async () => {
  const q = new PhotoQueue(async () => {}, "w1");
  const cb = vi.fn();
  const stop = watchQueue(q, cb);
  await q.enqueue(item("a"));
  expect(cb).toHaveBeenCalled();
  stop();
  cb.mockClear();
  await q.enqueue(item("b"));
  expect(cb).not.toHaveBeenCalled();
});

test("a permanent error parks the photo instead of blocking the queue", async () => {
  const q = new PhotoQueue(async (it) => {
    if (it.localId === "bad") throw new PermanentUploadError("Refusé (409)");
  }, "w2");
  await q.enqueue(item("bad"));
  await q.enqueue(item("good"));
  await q.process();
  expect(await q.pending()).toBe(0);
  const left = await q.items();
  expect(left.map((i) => [i.localId, i.error])).toEqual([["bad", "Refusé (409)"]]);
  await q.remove("bad");
  expect(await q.items()).toHaveLength(0);
});

test("deploy safety: node engine pinned, prisma available at runtime, no CDN worker", () => {
  expect((pkg as { engines?: { node?: string } }).engines?.node).toBe(">=20.9");
  expect((pkg.dependencies as Record<string, string>).prisma).toBeDefined();
  expect(COMPRESS_OPTIONS.useWebWorker).toBe(false);
});

beforeEach(async () => {
  await resetDb();
});

test("concurrent double-tap records a single signature per role", async () => {
  const base = { docType: "LEASE" as const, docId: "d", role: "OWNER" as const, signerName: "x", mention: "m", imagePng: "p", ip: "i", userAgent: "u", content: {} };
  await Promise.all([recordSignature(base), recordSignature(base), recordSignature(base)]);
  expect(await db.signature.count()).toBe(1);
});
