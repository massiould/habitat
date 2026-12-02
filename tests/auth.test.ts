import { beforeEach, describe, expect, test, vi } from "vitest";
import { resetDb } from "./helpers";
import { db } from "@/lib/db";

const { session } = vi.hoisted(() => ({ session: {} as { userId?: string; role?: "OWNER" | "TENANT" } }));
vi.mock("@/lib/session", () => ({ getSession: async () => session }));

import { makeAccount, viewOf } from "./fixtures";
import { ensureOwner, hashPassword, inviteTenant, requireRole, resetTenantPassword, verifyCredentials } from "@/lib/auth";

beforeEach(async () => {
  await resetDb();
  delete session.userId;
  delete session.role;
});

describe("verifyCredentials", () => {
  test("accepts right password, rejects wrong one and inactive users", async () => {
    await db.user.create({ data: { username: "u1", passwordHash: await hashPassword("secret"), role: "TENANT" } });
    expect((await verifyCredentials("u1", "secret"))?.username).toBe("u1");
    expect(await verifyCredentials("u1", "nope")).toBeNull();
    await db.user.update({ where: { username: "u1" }, data: { active: false } });
    expect(await verifyCredentials("u1", "secret")).toBeNull();
  });

  test("ensureOwner creates the owner from env", async () => {
    await ensureOwner();
    expect((await verifyCredentials("bailleur", "owner-pass"))?.role).toBe("OWNER");
  });
});

describe("inviteTenant / resetTenantPassword", () => {
  test("an invitation keeps the current tenant; a reset replaces only the password", async () => {
    const { lease, tenant } = await makeAccount("Z");
    const a = await inviteTenant(await viewOf(lease.id), { fullName: "Alice Martin", email: "alice@exemple.test" });
    expect(await db.user.count({ where: { role: "TENANT" } })).toBe(2);
    expect(await db.user.findUnique({ where: { id: tenant.id } })).not.toBeNull();
    expect(a.password).toHaveLength(12);
    expect(a.username).toMatch(/^locataire-\d{4}$/);
    const b = await resetTenantPassword(await viewOf(lease.id), a.userId);
    expect(b.username).toBe(a.username);
    expect(await verifyCredentials(a.username!, a.password!)).toBeNull();
    expect(await verifyCredentials(b.username, b.password)).not.toBeNull();
    expect(await db.user.count({ where: { role: "TENANT" } })).toBe(2);
  });
});

describe("requireRole", () => {
  test("throws 403 for a tenant on owner routes, 401 without session", async () => {
    const { lease } = await makeAccount("Z");
    const t = await inviteTenant(await viewOf(lease.id), { fullName: "Alice Martin", email: "alice@exemple.test" });
    const u = await verifyCredentials(t.username!, t.password!);
    await expect(requireRole("OWNER")).rejects.toMatchObject({ status: 401 });
    session.userId = u!.id;
    session.role = "TENANT";
    await expect(requireRole("OWNER")).rejects.toMatchObject({ status: 403 });
    await expect(requireRole("TENANT")).rejects.toMatchObject({ status: 403, message: "ONBOARDING" });
    await db.user.update({ where: { id: u!.id }, data: { mustChangePassword: false, emailVerifiedAt: new Date() } });
    expect((await requireRole("TENANT")).id).toBe(u!.id);
  });
});
