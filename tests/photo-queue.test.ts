import "fake-indexeddb/auto";
import { expect, test, vi } from "vitest";
import { PhotoQueue, type QueueItem } from "@/components/PhotoQueue";

const item = (id: string): QueueItem => ({ localId: id, inventoryId: "i", sectionKey: "wc", phase: "ENTREE", blob: new Blob(["x"], { type: "image/jpeg" }), takenAt: new Date().toISOString() });

test("retries until upload succeeds", async () => {
  let calls = 0;
  const up = vi.fn(async () => {
    calls++;
    if (calls < 3) throw new Error("offline");
  });
  const q = new PhotoQueue(up, "t1");
  await q.enqueue(item("a"));
  expect(await q.pending()).toBe(1);
  await q.process();
  await q.process();
  expect(await q.pending()).toBe(1);
  await q.process();
  expect(await q.pending()).toBe(0);
  expect(up).toHaveBeenCalledTimes(3);
});

test("items survive a new queue instance", async () => {
  const q1 = new PhotoQueue(async () => { throw new Error("offline"); }, "t2");
  await q1.enqueue(item("b"));
  await q1.process();
  const q2 = new PhotoQueue(async () => {}, "t2");
  expect(await q2.pending()).toBe(1);
  await q2.process();
  expect(await q2.pending()).toBe(0);
});
