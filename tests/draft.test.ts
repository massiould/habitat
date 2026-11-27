import { beforeEach, expect, test } from "vitest";
import { clearDraftKeys, loadDraft, mergeValues, saveDraft } from "@/lib/inventory/draft";

class MemStorage {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}
beforeEach(() => {
  (globalThis as unknown as { localStorage: MemStorage }).localStorage = new MemStorage();
});

test("draft round-trip and selective clear", () => {
  saveDraft("i1", { a: "1", b: "2" });
  saveDraft("i1", { c: "3" });
  expect(loadDraft("i1")).toEqual({ a: "1", b: "2", c: "3" });
  clearDraftKeys("i1", { a: "1", b: "other" });
  expect(loadDraft("i1")).toEqual({ b: "2", c: "3" });
});

test("draft wins over server values", () => {
  expect(mergeValues({ a: "srv", b: "srv" }, { b: "local" })).toEqual({ a: "srv", b: "local" });
});

test("broken storage never throws", () => {
  (globalThis as unknown as { localStorage: unknown }).localStorage = { getItem() { throw new Error("x"); }, setItem() { throw new Error("x"); }, removeItem() { throw new Error("x"); } };
  expect(() => saveDraft("i", { a: "1" })).not.toThrow();
  expect(loadDraft("i")).toEqual({});
});
