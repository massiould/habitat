import { beforeEach, expect, test, vi } from "vitest";
import pdf from "pdf-parse";
import { resetDb } from "./helpers";
import { db } from "@/lib/db";
import example from "../private/seed.example.json";
import { seed } from "../scripts/seed";
import { linkOwner, linkTenant, viewOf } from "./fixtures";
import { issueReceipt, resendReceipt } from "@/lib/receipt/issue";
import { toCents, periodBounds, periodLabel, prorata, receiptLabel } from "@/lib/receipt/amounts";
import type { MailInput } from "@/lib/mail";

const { session } = vi.hoisted(() => ({ session: {} as { userId?: string; role?: "OWNER" | "TENANT" } }));
vi.mock("@/lib/session", () => ({ getSession: async () => session }));
import { GET as listRoute, POST as issueRoute } from "@/app/api/receipts/route";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

function fakeDeps(failMail = false) {
  const store = new Map<string, Uint8Array>();
  const mails: MailInput[] = [];
  return {
    store,
    mails,
    deps: {
      putObject: vi.fn(async (k: string, b: Uint8Array | Buffer) => void store.set(k, new Uint8Array(b))),
      getObject: vi.fn(async (k: string) => Buffer.from(store.get(k)!)),
      sendMail: vi.fn(async (m: MailInput) => {
        if (failMail) throw new Error("Mailjet en panne");
        mails.push(m);
      }),
    },
  };
}

let leaseId = "";
async function signedLease() {
  const lease = await seed(example);
  leaseId = lease.id;
  await db.lease.update({
    where: { id: lease.id },
    data: { lockedAt: new Date(), tenantFields: { tenantEmail: "loc@x.fr" }, ownerFields: { ownerStreet: "2 rue du Bailleur", signPlace: "Toulouse" } },
  });
  await db.signature.create({ data: { docType: "LEASE", docId: lease.id, role: "OWNER", signerName: "B", mention: "m", imagePng: PNG, ip: "i", userAgent: "u", contentHash: "h" } });
}

beforeEach(async () => {
  await resetDb();
  await signedLease();
});

test("amount and period helpers", () => {
  expect(toCents("500,00")).toBe(50000);
  expect(toCents("1 200.5 €")).toBe(120050);
  expect(toCents("-3")).toBeNull();
  expect(toCents("abc")).toBeNull();
  expect(periodLabel("2026-02")).toBe("février 2026");
  expect(periodBounds("2028-02")).toEqual({ from: "01/02/2028", to: "29/02/2028" });
  expect(periodBounds("2026-11", { firstDay: 15, lastDay: 30 })).toEqual({ from: "15/11/2026", to: "30/11/2026" });
  expect(receiptLabel("2026-11", { firstDay: 15, lastDay: 30 })).toBe("novembre 2026 (du 15 au 30)");
  expect(prorata(65000, 16, 30)).toBe(34667);
});

test("partial period: amounts default to the lease amounts pro rata of the days", async () => {
  const f = fakeDeps();
  const { receipt } = await issueReceipt(await viewOf(leaseId), { period: "2026-11", paidOn: "2026-11-16", firstDay: 15, lastDay: 30 }, f.deps);
  // 500 € et 20 € × 16/30
  expect([receipt.firstDay, receipt.lastDay, receipt.rentCents, receipt.chargesCents]).toEqual([15, 30, 26667, 1067]);
  expect(f.mails[0].subject).toBe("Quittance de loyer — novembre 2026 (du 15 au 30)");
  const text = (await pdf(Buffer.from(f.store.get(receipt.pdfKey!)!))).text.replace(/\s+/g, " ");
  expect(text).toContain("du 15 novembre 2026 au 30 novembre 2026");
  expect(text).toContain("prorata : 16 jours sur 30");
  expect(text).toContain("277,34 €");
});

test("partial period: invalid days rejected, full-month span stored as a full month", async () => {
  const f = fakeDeps();
  await expect(issueReceipt(await viewOf(leaseId), { period: "2026-11", paidOn: "2026-11-16", firstDay: 20, lastDay: 10 }, f.deps)).rejects.toMatchObject({ status: 422 });
  await expect(issueReceipt(await viewOf(leaseId), { period: "2026-02", paidOn: "2026-11-16", firstDay: 1, lastDay: 30 }, f.deps)).rejects.toMatchObject({ status: 422 });
  const { receipt } = await issueReceipt(await viewOf(leaseId), { period: "2026-11", paidOn: "2026-11-16", firstDay: 1, lastDay: 30 }, f.deps);
  expect([receipt.firstDay, receipt.lastDay, receipt.rentCents]).toEqual([null, null, 50000]);
});

test("issuing creates the PDF, stores it and emails the tenant with the receipt attached", async () => {
  const f = fakeDeps();
  const { receipt, emailError } = await issueReceipt(await viewOf(leaseId), { period: "2026-11", paidOn: "2026-11-03" }, f.deps);
  expect(emailError).toBeUndefined();
  expect(receipt.rentCents).toBe(50000);
  expect(receipt.chargesCents).toBe(2000);
  expect(receipt.pdfKey).toBe(`accounts/acc_legacy/receipts/${leaseId}/quittance-2026-11.pdf`);
  expect(receipt.emailedTo).toBe("loc@x.fr");
  expect(f.mails).toHaveLength(1);
  expect(f.mails[0].to).toEqual(["loc@x.fr"]);
  expect(f.mails[0].subject).toContain("novembre 2026");
  expect(f.mails[0].attachment?.filename).toBe("Quittance de loyer 2026-11.pdf");
  const text = (await pdf(Buffer.from(f.store.get(receipt.pdfKey!)!))).text.replace(/\s+/g, " ");
  expect(text).toContain("Quittance");
  expect(text).toContain("du 1er novembre 2026 au 30 novembre 2026");
  expect(text).toContain("520,00 €");
  expect(text).toContain("01/11/2026 au 30/11/2026");
  expect(text).toContain("2 rue du Bailleur");
});

test("custom amounts (e.g. prorata) override the lease defaults", async () => {
  const { receipt } = await issueReceipt(await viewOf(leaseId), { period: "2026-10", paidOn: "2026-10-15", rent: "250", charges: "10,5" }, fakeDeps().deps);
  expect([receipt.rentCents, receipt.chargesCents]).toEqual([25000, 1050]);
});

test("one receipt per month; invalid inputs rejected", async () => {
  const f = fakeDeps();
  await issueReceipt(await viewOf(leaseId), { period: "2026-11", paidOn: "2026-11-03" }, f.deps);
  await expect(issueReceipt(await viewOf(leaseId), { period: "2026-11", paidOn: "2026-11-04" }, f.deps)).rejects.toMatchObject({ status: 409 });
  await expect(issueReceipt(await viewOf(leaseId), { period: "2026-13", paidOn: "2026-11-04" }, f.deps)).rejects.toMatchObject({ status: 422 });
  await expect(issueReceipt(await viewOf(leaseId), { period: "2026-12", paidOn: "2999-01-01" }, f.deps)).rejects.toMatchObject({ status: 422 });
  await expect(issueReceipt(await viewOf(leaseId), { period: "2026-12", paidOn: "2026-12-01", rent: "x" }, f.deps)).rejects.toMatchObject({ status: 422 });
  expect(await db.rentReceipt.count()).toBe(1);
});

test("unsigned lease: no receipt", async () => {
  await db.lease.update({ where: { id: leaseId }, data: { lockedAt: null } });
  await expect(issueReceipt(await viewOf(leaseId), { period: "2026-11", paidOn: "2026-11-03" }, fakeDeps().deps)).rejects.toMatchObject({ status: 409 });
});

test("email failure keeps the receipt; it can be resent", async () => {
  const broken = fakeDeps(true);
  const { receipt, emailError } = await issueReceipt(await viewOf(leaseId), { period: "2026-11", paidOn: "2026-11-03" }, broken.deps);
  expect(emailError).toMatch(/Mailjet en panne/);
  expect(receipt.emailedAt).toBeNull();
  const ok = fakeDeps();
  ok.store.set(receipt.pdfKey!, broken.store.get(receipt.pdfKey!)!);
  const r = await resendReceipt(await viewOf(leaseId), receipt.id, ok.deps);
  expect(r.emailedTo).toBe("loc@x.fr");
  expect(ok.mails).toHaveLength(1);
});

test("storage failure rolls back so the owner can retry", async () => {
  const f = fakeDeps();
  f.deps.putObject.mockRejectedValueOnce(new Error("R2 down"));
  await expect(issueReceipt(await viewOf(leaseId), { period: "2026-11", paidOn: "2026-11-03" }, f.deps)).rejects.toThrow("R2 down");
  expect(await db.rentReceipt.count()).toBe(0);
  await issueReceipt(await viewOf(leaseId), { period: "2026-11", paidOn: "2026-11-03" }, f.deps);
  expect(await db.rentReceipt.count()).toBe(1);
});

test("routes: tenant can list but not issue; owner sees defaults", async () => {
  const tenant = await db.user.create({ data: { username: "t", passwordHash: "x", role: "TENANT", emailVerifiedAt: new Date() } });
  await linkTenant(leaseId, tenant.id);
  session.userId = tenant.id;
  session.role = "TENANT";
  const post = await issueRoute(new Request("http://x", { method: "POST", body: JSON.stringify({ period: "2026-11", paidOn: "2026-11-03" }) }));
  expect(post.status).toBe(403);
  const list = await (await listRoute(new Request("http://x"))).json();
  expect(list.receipts).toEqual([]);
  expect(list.defaults).toBeUndefined();

  const owner = await db.user.create({ data: { username: "bailleur", passwordHash: "x", role: "OWNER" } });
  await linkOwner(owner.id);
  session.userId = owner.id;
  session.role = "OWNER";
  const ownerList = await (await listRoute(new Request("http://x"))).json();
  expect(ownerList).toMatchObject({ leaseSigned: true, defaults: { rentCents: 50000, chargesCents: 2000 } });
});
