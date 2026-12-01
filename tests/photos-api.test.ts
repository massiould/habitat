import { beforeEach, expect, test, vi } from "vitest";
import { resetDb } from "./helpers";
import { db } from "@/lib/db";
import example from "../private/seed.example.json";
import { seed } from "../scripts/seed";
import { linkTenant } from "./fixtures";

const { session } = vi.hoisted(() => ({ session: {} as { userId?: string; role?: "OWNER" | "TENANT" } }));
vi.mock("@/lib/session", () => ({ getSession: async () => session }));
vi.mock("@/lib/r2", () => ({ presignPut: async (k: string) => `https://r2/${k}`, presignGet: async (k: string) => `https://r2/${k}` }));

import { POST as presign } from "@/app/api/photos/presign/route";
import { POST as register, DELETE as remove } from "@/app/api/photos/route";
import { ensureOwner } from "@/lib/auth";

let invId = "";
const post = (fn: (r: Request) => Promise<Response>, body: unknown, method = "POST") => fn(new Request("http://x", { method, body: JSON.stringify(body) }));

beforeEach(async () => {
  await resetDb();
  await seed(example);
  invId = (await db.inventory.findFirstOrThrow()).id;
  await ensureOwner();
  const o = await db.user.findFirstOrThrow({ where: { role: "OWNER" } });
  session.userId = o.id;
  session.role = "OWNER";
});

test("tenant cannot presign", async () => {
  const t = await db.user.create({ data: { username: "t", passwordHash: "x", role: "TENANT", emailVerifiedAt: new Date(), initialsPng: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==" } });
  await linkTenant((await db.lease.findFirstOrThrow()).id, t.id);
  session.userId = t.id;
  session.role = "TENANT";
  expect((await post(presign, { inventoryId: invId, sectionKey: "wc", phase: "ENTREE" })).status).toBe(403);
});

test("presign gives a key under the inventory; unknown section refused", async () => {
  const d = await (await post(presign, { inventoryId: invId, sectionKey: "wc", phase: "ENTREE" })).json();
  expect(d.key).toMatch(new RegExp(`^accounts/acc_legacy/inventories/${invId}/ENTREE/wc/[a-z0-9]+\\.jpg$`));
  expect((await post(presign, { inventoryId: invId, sectionKey: "garage", phase: "ENTREE" })).status).toBe(400);
});

test("register validates prefix and is idempotent; delete works before lock only", async () => {
  const key = `inventories/${invId}/ENTREE/wc/abc.jpg`;
  const body = { key, inventoryId: invId, sectionKey: "wc", phase: "ENTREE", takenAt: new Date().toISOString() };
  expect((await post(register, { ...body, key: "inventories/other/ENTREE/wc/x.jpg" })).status).toBe(400);
  expect((await post(register, body)).status).toBe(200);
  expect((await post(register, body)).status).toBe(200);
  expect(await db.photo.count()).toBe(1);
  const p = await db.photo.findFirstOrThrow();
  await db.inventory.update({ where: { id: invId }, data: { entreeLockedAt: new Date() } });
  expect((await post(remove, { id: p.id }, "DELETE")).status).toBe(409);
  await db.inventory.update({ where: { id: invId }, data: { entreeLockedAt: null } });
  expect((await post(remove, { id: p.id }, "DELETE")).status).toBe(200);
  expect(await db.photo.count()).toBe(0);
});

test("adding a photo removes inventory signatures", async () => {
  await db.signature.create({ data: { docType: "INVENTORY", docId: invId, phase: "ENTREE", role: "OWNER", signerName: "a", mention: "m", imagePng: "p", ip: "i", userAgent: "u", contentHash: "h" } });
  await post(register, { key: `inventories/${invId}/ENTREE/wc/z.jpg`, inventoryId: invId, sectionKey: "wc", phase: "ENTREE", takenAt: new Date().toISOString() });
  expect(await db.signature.count()).toBe(0);
});
