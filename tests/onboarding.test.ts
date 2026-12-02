import { beforeEach, expect, test, vi } from "vitest";
import { resetDb } from "./helpers";
import { db } from "@/lib/db";
import example from "../private/seed.example.json";
import { seed } from "../scripts/seed";
import { linkOwner, viewOf } from "./fixtures";

const { session, mails, fin } = vi.hoisted(() => ({
  session: {} as { userId?: string; role?: "OWNER" | "TENANT"; save?: () => Promise<void> },
  mails: [] as { to: string[]; subject: string; text: string; html?: string }[],
  fin: { calls: [] as string[] },
}));
vi.mock("@/lib/session", () => ({ getSession: async () => Object.assign(session, { save: async () => {} }) }));
vi.mock("@/lib/mail", () => ({ sendMail: async (m: (typeof mails)[number]) => void mails.push(m) }));
vi.mock("@/lib/lease/finalize", () => ({ finalizeLease: async (l: { id: string }) => void fin.calls.push(l.id) }));

import { POST as login } from "@/app/api/login/route";
import { POST as sendCode } from "@/app/api/onboarding/email/route";
import { POST as verifyCode } from "@/app/api/onboarding/verify/route";
import { POST as setPassword } from "@/app/api/onboarding/password/route";
import { GET as me } from "@/app/api/me/route";
import { POST as saveInitials } from "@/app/api/me/initials/route";
import { GET as getLease } from "@/app/api/lease/route";
import { POST as signLease } from "@/app/api/lease/sign/route";
import { ensureOwner, inviteTenant } from "@/lib/auth";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const post = (fn: (r: Request) => Promise<Response>, body: unknown) => fn(new Request("http://x", { method: "POST", body: JSON.stringify(body), headers: { "x-forwarded-for": "1.1.1.1" } }));
const codeFromMail = () => /\b(\d{6})\b/.exec(mails.at(-1)!.text)![1];

let tmp = { username: "", password: "" };
let leaseId = "";

beforeEach(async () => {
  await resetDb();
  mails.length = 0;
  fin.calls.length = 0;
  leaseId = (await seed(example)).id;
  await ensureOwner();
  const t = await inviteTenant(await viewOf(leaseId), { fullName: example.conditions.tenantName, email: "invite@x.fr" });
  tmp = { username: t.username!, password: t.password! };
});

async function loginAsTenant(password = tmp.password) {
  return (await post(login, { username: tmp.username, password })).json();
}

async function onboard(email = "loc@x.fr", password = "monMotDePasse1") {
  await loginAsTenant();
  await post(sendCode, { email });
  expect((await post(verifyCode, { code: codeFromMail() })).status).toBe(200);
  expect((await post(setPassword, { password })).status).toBe(200);
}

test("a new tenant account must be onboarded: login redirects to /bienvenue and the lease is locked", async () => {
  expect((await loginAsTenant()).redirect).toBe("/bienvenue");
  const r = await getLease(new Request("http://x"));
  expect(r.status).toBe(403);
  expect((await r.json()).error).toBe("ONBOARDING");
});

test("email code: wrong code refused, 5 attempts max, right code verifies and fills the lease", async () => {
  await loginAsTenant();
  expect((await post(sendCode, { email: "pas-un-email" })).status).toBe(400);
  expect((await post(sendCode, { email: "Loc@X.fr" })).status).toBe(200);
  expect(mails).toHaveLength(1);
  expect(mails[0].to).toEqual(["loc@x.fr"]);
  const code = codeFromMail();
  const wrong = code === "000000" ? "111111" : "000000";
  expect((await post(verifyCode, { code: wrong })).status).toBe(400);
  expect((await post(verifyCode, { code })).status).toBe(200);
  const u = await db.user.findFirstOrThrow({ where: { role: "TENANT" } });
  expect(u.email).toBe("loc@x.fr");
  expect(u.emailVerifiedAt).not.toBeNull();
  // nouveau bail : l'email va dans les champs du locataire, pas dans Lease.tenantFields
  const lt = await db.leaseTenant.findFirstOrThrow({ where: { leaseId, userId: u.id } });
  expect((lt.fields as Record<string, string>).tenantEmail).toBe("loc@x.fr");
  const l = await db.lease.findUniqueOrThrow({ where: { id: leaseId } });
  expect(l.tenantFields).toEqual({});
});

test("bail repris non signé : l'email vérifié va dans Lease.tenantFields ; bail signé inchangé", async () => {
  await db.lease.update({ where: { id: leaseId }, data: { tenantFields: { tenantEmail: "ancien@x.fr", tenantPhone: "1" } } });
  await loginAsTenant();
  await post(sendCode, { email: "loc@x.fr" });
  expect((await post(verifyCode, { code: codeFromMail() })).status).toBe(200);
  const l = await db.lease.findUniqueOrThrow({ where: { id: leaseId } });
  expect(l.tenantFields).toEqual({ tenantEmail: "loc@x.fr", tenantPhone: "1" });
  expect(((await db.leaseTenant.findFirstOrThrow({ where: { leaseId } })).fields as Record<string, string>).tenantEmail).toBe("invite@x.fr");

  await db.lease.update({ where: { id: leaseId }, data: { lockedAt: new Date(), tenantFields: { tenantEmail: "ancien@x.fr" } } });
  await db.user.updateMany({ where: { role: "TENANT" }, data: { emailCodeSentAt: null } });
  await post(sendCode, { email: "autre@x.fr" });
  expect((await post(verifyCode, { code: codeFromMail() })).status).toBe(200);
  expect((await db.lease.findUniqueOrThrow({ where: { id: leaseId } })).tenantFields).toEqual({ tenantEmail: "ancien@x.fr" });
});

test("too many wrong codes invalidate the code", async () => {
  await loginAsTenant();
  await post(sendCode, { email: "loc@x.fr" });
  const code = codeFromMail();
  const wrong = code === "000000" ? "111111" : "000000";
  for (let i = 0; i < 5; i++) await post(verifyCode, { code: wrong });
  expect((await post(verifyCode, { code })).status).toBe(400);
});

test("password: needs a verified email and 8+ chars; the temporary password then stops working", async () => {
  await loginAsTenant();
  expect((await post(setPassword, { password: "monMotDePasse1" })).status).toBe(409);
  await post(sendCode, { email: "loc@x.fr" });
  await post(verifyCode, { code: codeFromMail() });
  expect((await post(setPassword, { password: "court" })).status).toBe(400);
  expect((await post(setPassword, { password: "monMotDePasse1" })).status).toBe(200);
  expect((await post(login, { username: tmp.username, password: tmp.password })).status).toBe(401);
  expect((await loginAsTenant("monMotDePasse1")).redirect).toBe("/bail");
  expect((await getLease(new Request("http://x"))).status).toBe(200);
});

test("tenant can log in with the verified email as username", async () => {
  await onboard("loc@x.fr", "monMotDePasse1");
  const r = await post(login, { username: "LOC@x.fr", password: "monMotDePasse1" });
  expect((await r.json()).redirect).toBe("/bail");
});

test("/api/me reports onboarding and initials state", async () => {
  await loginAsTenant();
  let m = await (await me()).json();
  expect(m).toMatchObject({ role: "TENANT", needsOnboarding: true, emailVerified: false, hasInitials: false });
  await onboard();
  expect((await post(saveInitials, { initialsPng: PNG })).status).toBe(200);
  m = await (await me()).json();
  expect(m).toMatchObject({ needsOnboarding: false, emailVerified: true, hasInitials: true, email: "loc@x.fr" });
});

test("initials are required to sign the lease, and can be given with the signature", async () => {
  await onboard();
  const tenantFields = { tenantBirth: "x", tenantAddress: "y", tenantEmail: "loc@x.fr", tenantPhone: "2" };
  const ownerFields = { ownerEmail: "o@x.fr", ownerPhone: "1", startDate: "2026-11-28", iban: "FR76", visaNumber: "V1", heating: "collectif", noiseZone: "n'est pas", pastDisaster: "n'a pas subi", signPlace: "Toulouse", signDate: "2026-11-28" };
  await db.lease.update({ where: { id: leaseId }, data: { ownerFields, tenantFields } });
  const sig = { signerName: "M", mention: "Lu et approuvé", imagePng: PNG };
  const r1 = await post(signLease, sig);
  expect(r1.status).toBe(422);
  expect((await r1.json()).error).toMatch(/initiales/i);
  expect((await post(signLease, { ...sig, initialsPng: PNG })).status).toBe(200);
  expect((await db.user.findFirstOrThrow({ where: { role: "TENANT" } })).initialsPng).toBe(PNG);
});

test("the lease is finalized only once both parties have signed AND given their initials", async () => {
  await onboard();
  const tenantFields = { tenantBirth: "x", tenantAddress: "y", tenantEmail: "loc@x.fr", tenantPhone: "2" };
  const ownerFields = { ownerEmail: "o@x.fr", ownerPhone: "1", startDate: "2026-11-28", iban: "FR76", visaNumber: "V1", heating: "collectif", noiseZone: "n'est pas", pastDisaster: "n'a pas subi", signPlace: "Toulouse", signDate: "2026-11-28" };
  await db.lease.update({ where: { id: leaseId }, data: { ownerFields, tenantFields } });
  // le bailleur a signé AVANT la fonction initiales (cas réel en production)
  await db.signature.create({ data: { docType: "LEASE", docId: leaseId, role: "OWNER", signerName: "H", mention: "Lu et approuvé", imagePng: PNG, ip: "i", userAgent: "u", contentHash: "h" } });
  expect((await post(signLease, { signerName: "M", mention: "Lu et approuvé", imagePng: PNG, initialsPng: PNG })).status).toBe(200);
  expect(fin.calls).toEqual([]); // initiales du bailleur manquantes
  const owner = await db.user.findFirstOrThrow({ where: { role: "OWNER" } });
  session.userId = owner.id;
  session.role = "OWNER";
  expect((await post(saveInitials, { initialsPng: PNG })).status).toBe(200);
  expect(fin.calls).toEqual([leaseId]);
});

test("a new tenant access always requires onboarding", async () => {
  const u = await db.user.findFirstOrThrow({ where: { role: "TENANT" } });
  expect(u.mustChangePassword).toBe(true);
  expect(u.emailVerifiedAt).toBeNull();
});

test("owner initials are found whichever owner account holds them (username changed)", async () => {
  const { partiesInitials } = await import("@/lib/auth");
  const old = await db.user.create({ data: { username: "ancien-bailleur", passwordHash: "x", role: "OWNER" } });
  await linkOwner(old.id);
  await db.user.update({ where: { username: process.env.OWNER_USERNAME! }, data: { initialsPng: PNG } });
  expect((await partiesInitials(await viewOf(leaseId))).OWNER).toBe(PNG);
});
