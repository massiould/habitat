import { beforeEach, expect, test, vi } from "vitest";
import { resetDb } from "./helpers";
import { db } from "@/lib/db";
import example from "../private/seed.example.json";
import { seed } from "../scripts/seed";
import { linkTenant } from "./fixtures";

const { session } = vi.hoisted(() => ({ session: {} as { userId?: string; role?: "OWNER" | "TENANT" } }));
vi.mock("@/lib/session", () => ({ getSession: async () => session }));

import { PATCH } from "@/app/api/inventory/values/route";
import { GET } from "@/app/api/inventory/route";
import { ensureOwner } from "@/lib/auth";

const patch = (changes: Record<string, string>) => PATCH(new Request("http://x", { method: "PATCH", body: JSON.stringify({ changes }) }));
let invId = "";

beforeEach(async () => {
  await resetDb();
  await seed(example);
  invId = (await db.inventory.findFirstOrThrow()).id;
  await ensureOwner();
  const o = await db.user.findFirstOrThrow({ where: { role: "OWNER" } });
  session.userId = o.id;
  session.role = "OWNER";
});

test("tenant cannot write", async () => {
  const t = await db.user.create({ data: { username: "t", passwordHash: "x", role: "TENANT", emailVerifiedAt: new Date(), initialsPng: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==" } });
  await linkTenant((await db.lease.findFirstOrThrow()).id, t.id);
  session.userId = t.id;
  session.role = "TENANT";
  expect((await patch({ "room.wc.0.entree": "B" })).status).toBe(403);
});

test("owner writes a batch, sortie keys are refused in phase entrée", async () => {
  expect((await patch({ "room.wc.0.entree": "B", "room.wc.0.nature": "Bois" })).status).toBe(200);
  const v = (await db.inventory.findUniqueOrThrow({ where: { id: invId } })).values as Record<string, string>;
  expect(v["room.wc.0.entree"]).toBe("B");
  expect(v["furn.frigo.entree"]).toBe("N");
  expect((await patch({ "room.wc.0.sortie": "M" })).status).toBe(400);
  expect((await patch({ "room.wc.0.entree": "Z" })).status).toBe(400);
});

test("locked entrée → 409, and edits remove signatures", async () => {
  await db.signature.create({ data: { docType: "INVENTORY", docId: invId, phase: "ENTREE", role: "OWNER", signerName: "a", mention: "m", imagePng: "p", ip: "i", userAgent: "u", contentHash: "h" } });
  await patch({ "general.obs": "RAS" });
  expect(await db.signature.count()).toBe(0);
  await db.inventory.update({ where: { id: invId }, data: { entreeLockedAt: new Date() } });
  expect((await patch({ "general.obs": "x" })).status).toBe(409);
});

test("GET returns structure, values and parking-resolved titles", async () => {
  const d = await (await GET(new Request("http://x"))).json();
  expect(d.structure.rooms).toHaveLength(8);
  expect(d.roomTitles.parking).toBe("Parking n° X1");
  expect(d.values["furn.lit160.obs"]).toBe("Très bon état");
});
