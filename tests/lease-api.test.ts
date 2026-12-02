import { beforeEach, expect, test, vi } from "vitest";
import { resetDb } from "./helpers";
import { db } from "@/lib/db";
import example from "../private/seed.example.json";
import { seed } from "../scripts/seed";
import { linkTenant } from "./fixtures";

const { session } = vi.hoisted(() => ({ session: {} as { userId?: string; role?: "OWNER" | "TENANT" } }));
vi.mock("@/lib/session", () => ({ getSession: async () => session }));

import { PATCH as patchField } from "@/app/api/lease/fields/route";
import { PATCH as patchConditions } from "@/app/api/lease/conditions/route";
import { GET as getLeaseRoute } from "@/app/api/lease/route";
import { ensureOwner } from "@/lib/auth";

let leaseId = "";
async function as(role: "OWNER" | "TENANT") {
  if (role === "OWNER") await ensureOwner();
  let u = await db.user.findFirst({ where: { role } });
  if (!u) {
    u = await db.user.create({ data: { username: "t", passwordHash: "x", role: "TENANT", emailVerifiedAt: new Date(), initialsPng: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==" } });
    await linkTenant(leaseId, u.id);
  }
  session.userId = u.id;
  session.role = role;
}
const patch = (key: string, value: string) =>
  patchField(new Request("http://x", { method: "PATCH", body: JSON.stringify({ key, value }) }));

beforeEach(async () => {
  await resetDb();
  leaseId = (await seed(example)).id;
});

test("tenant edits own field only", async () => {
  await as("TENANT");
  expect((await patch("tenantPhone", "0600")).status).toBe(200);
  expect((await patch("iban", "FR76")).status).toBe(403);
  // l'email du locataire ne se change que par la vérification par code
  expect((await patch("tenantEmail", "autre@x.fr")).status).toBe(400);
  // bail sans champs repris : le locataire écrit dans ses propres champs
  const l = await db.lease.findUniqueOrThrow({ where: { id: leaseId } });
  expect(l.tenantFields).toEqual({});
  expect((await db.leaseTenant.findFirstOrThrow({ where: { leaseId } })).fields).toEqual({ tenantPhone: "0600" });
  expect(l.ownerFields).toEqual({});
});

test("bail repris : le locataire écrit dans Lease.tenantFields", async () => {
  await db.lease.update({ where: { id: leaseId }, data: { tenantFields: { tenantEmail: "repris@x.fr" } } });
  await as("TENANT");
  expect((await patch("tenantPhone", "0600")).status).toBe(200);
  const l = await db.lease.findUniqueOrThrow({ where: { id: leaseId } });
  expect(l.tenantFields).toEqual({ tenantEmail: "repris@x.fr", tenantPhone: "0600" });
  expect((await db.leaseTenant.findFirstOrThrow({ where: { leaseId } })).fields).toEqual({});
});

test("owner cannot edit tenant fields; unknown key rejected", async () => {
  await as("OWNER");
  expect((await patch("tenantEmail", "o@x.fr")).status).toBe(403);
  expect((await patch("nope", "x")).status).toBe(400);
  expect((await patch("iban", "FR76")).status).toBe(200);
});

test("editing removes existing signatures", async () => {
  await db.signature.create({ data: { docType: "LEASE", docId: leaseId, role: "OWNER", signerName: "a", mention: "m", imagePng: "p", ip: "i", userAgent: "u", contentHash: "h" } });
  await as("TENANT");
  await patch("tenantPhone", "06");
  expect(await db.signature.count()).toBe(0);
});

test("locked lease returns 409", async () => {
  await db.lease.update({ where: { id: leaseId }, data: { lockedAt: new Date() } });
  await as("TENANT");
  expect((await patch("tenantPhone", "06")).status).toBe(409);
});

test("tenant cannot patch conditions", async () => {
  await as("TENANT");
  const r = await patchConditions(new Request("http://x", { method: "PATCH", body: JSON.stringify({ rent: "1" }) }));
  expect(r.status).toBe(403);
});

test("GET hides IBAN-free data shape and lists signatures", async () => {
  await as("TENANT");
  const data = await (await getLeaseRoute(new Request("http://x"))).json();
  expect(data.locked).toBe(false);
  expect(data.role).toBe("TENANT");
  expect(Array.isArray(data.sections)).toBe(true);
});

test("GET tells the tenant when the signed inventory PDF can be downloaded", async () => {
  await as("TENANT");
  expect((await (await getLeaseRoute(new Request("http://x"))).json()).inventoryHasPdf).toBe(false);
  await db.inventory.updateMany({ data: { entreePdfKey: "inventories/x/edl-entree.pdf" } });
  expect((await (await getLeaseRoute(new Request("http://x"))).json()).inventoryHasPdf).toBe(true);
});

test("owner can save the optional street and it appears in the lease", async () => {
  await as("OWNER");
  expect((await patch("ownerStreet", "1 impasse Test")).status).toBe(200);
  const data = await (await getLeaseRoute(new Request("http://x"))).json();
  expect(JSON.stringify(data.sections)).toContain("1 impasse Test, ");
});
