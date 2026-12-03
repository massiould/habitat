import { beforeEach, expect, test, vi } from "vitest";
import bcrypt from "bcryptjs";
import { resetDb } from "./helpers";
import { db } from "@/lib/db";
import { as, linkTenant, makeAccount } from "./fixtures";
import { createIssue, postMessage, type IssueDeps, type UploadedImage } from "@/lib/issues";
import type { MailInput } from "@/lib/mail";

vi.mock("@/lib/session", async () => {
  const { session } = await import("./session-state");
  return { getSession: async () => session };
});
const r2 = vi.hoisted(() => ({ puts: [] as string[] }));
const mails = vi.hoisted(() => [] as { to: string[]; subject: string }[]);
vi.mock("@/lib/r2", () => ({
  putObject: vi.fn(async (k: string) => void r2.puts.push(k)),
  presignGet: vi.fn(async (k: string) => `https://r2.example.test/${k}`),
}));
vi.mock("@/lib/mail", () => ({ sendMail: vi.fn(async (m: { to: string[]; subject: string }) => void mails.push(m)) }));
import * as issuesRoute from "@/app/api/issues/route";
import * as issueRoute from "@/app/api/issues/[id]/route";
import * as messagesRoute from "@/app/api/issues/[id]/messages/route";
import * as photoRoute from "@/app/api/issues/photos/[id]/route";
import { GET as propertiesRoute } from "@/app/api/properties/route";

const SIG: Record<string, number[]> = {
  "image/jpeg": [0xff, 0xd8, 0xff],
  "image/png": [0x89, 0x50, 0x4e, 0x47],
  "image/webp": [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50],
};
const bytesOf = (type: string, size = 16) => {
  const b = new Uint8Array(Math.max(size, 16));
  b.set(SIG[type] ?? []);
  return b;
};
const img = (type = "image/jpeg", size = 16) => new File([bytesOf(type, size)], "p", { type });
const image = (): UploadedImage => ({ bytes: bytesOf("image/jpeg"), contentType: "image/jpeg" });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

function form(f: Record<string, string>, files: Record<string, File[]> = {}) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(f)) fd.set(k, v);
  for (const [k, list] of Object.entries(files)) list.forEach((x) => fd.append(k, x));
  return fd;
}
const post = (url: string, fd: FormData) => new Request(`http://x${url}`, { method: "POST", body: fd });
const issueForm = (n = 0, extra: Record<string, File[]> = {}) =>
  form({ category: "FUITE", title: "Fuite sous l'évier", description: "Ça coule depuis hier" }, { photos: Array.from({ length: n }, () => img()), ...extra });

function fake(start = new Date("2026-12-01T10:00:00Z")) {
  const sent: MailInput[] = [];
  const state = { now: start };
  const deps: IssueDeps = {
    putObject: vi.fn(async () => {}),
    sendMail: vi.fn(async (m: MailInput) => void sent.push(m)),
    now: () => state.now,
  };
  return { sent, state, deps };
}

let A: Awaited<ReturnType<typeof makeAccount>>;
let B: Awaited<ReturnType<typeof makeAccount>>;

beforeEach(async () => {
  await resetDb();
  r2.puts.length = 0;
  mails.length = 0;
  A = await makeAccount("a");
  B = await makeAccount("b");
  await db.lease.updateMany({ data: { lockedAt: new Date() } });
});

async function open(): Promise<string> {
  as(A.tenant);
  const r = await issuesRoute.POST(post("/api/issues", issueForm(0)));
  expect(r.status).toBe(201);
  return (await r.json()).id;
}

test("le locataire crée un signalement avec 2 photos ; le bailleur reçoit un email", async () => {
  const { deps, sent } = fake();
  const { id } = await createIssue(A.tenant, undefined, { category: "FUITE", title: "Fuite sous l'évier", description: "d", photos: [image(), image()] }, deps);
  expect(await db.issue.count()).toBe(1);
  const photos = await db.issuePhoto.findMany();
  expect(photos).toHaveLength(2);
  for (const p of photos) expect(p.r2Key.startsWith(`accounts/${A.accountId}/issues/${id}/`)).toBe(true);
  expect(sent).toHaveLength(1);
  expect(sent[0].to).toEqual([A.owner.email]);
  expect(sent[0].subject).toContain("Fuite sous l'évier");
  expect(sent[0].html).toContain(`https://habitat.example.test/signalements/${id}?bail=${A.lease.id}`);
});

test("bailleur sans email de compte (cas de la production) : prévenu à l'email de son identité sur le bail", async () => {
  await db.user.update({ where: { id: A.owner.id }, data: { email: null, emailVerifiedAt: null } });
  await db.lease.update({ where: { id: A.lease.id }, data: { ownerFields: { ownerEmail: "Bailleur@Example.test" } } });
  const { deps, sent } = fake();
  const { id } = await createIssue(A.tenant, undefined, { category: "FUITE", title: "t", description: "d", photos: [] }, deps);
  expect(sent).toHaveLength(1);
  expect(sent[0].to).toEqual(["bailleur@example.test"]);
  as(A.tenant);
  const { deps: d2, sent: s2, state } = fake();
  state.now = new Date("2026-12-01T12:00:00Z");
  await postMessage(A.tenant, id, { body: "relance" }, d2);
  expect(s2.map((m) => m.to)).toEqual([["bailleur@example.test"]]);
});

test("le bailleur ne peut pas créer de signalement", async () => {
  as(A.owner);
  expect((await issuesRoute.POST(post("/api/issues", issueForm()))).status).toBe(403);
  expect(await db.issue.count()).toBe(0);
});

test("bail non signé → 409", async () => {
  await db.lease.update({ where: { id: A.lease.id }, data: { lockedAt: null } });
  as(A.tenant);
  const r = await issuesRoute.POST(post("/api/issues", issueForm()));
  expect(r.status).toBe(409);
  expect((await r.json()).error).toBe("Le bail n'est pas encore signé");
});

test("6 photos, photo de 9 Mo ou type text/plain → 422 et rien n'est écrit", async () => {
  as(A.tenant);
  for (const fd of [issueForm(6), issueForm(0, { photos: [img("image/jpeg", 9 * 1024 * 1024)] }), issueForm(0, { photos: [img("text/plain")] })]) {
    expect((await issuesRoute.POST(post("/api/issues", fd))).status).toBe(422);
  }
  expect(await db.issue.count()).toBe(0);
  expect(r2.puts).toHaveLength(0);
  expect(mails).toHaveLength(0);
  const bad = await issuesRoute.POST(new Request("http://x/api/issues", { method: "POST", body: "{}", headers: { "content-type": "application/json" } }));
  expect(bad.status).toBe(422);
});

test("HEIC, octets non conformes au type annoncé → 422 ; PNG et WebP valides → 201", async () => {
  as(A.tenant);
  const junk = (type: string) => new File([new Uint8Array(16)], "p", { type });
  for (const f of [img("image/heic"), junk("image/jpeg"), junk("image/png"), junk("image/webp"), new File([bytesOf("image/png")], "p", { type: "image/jpeg" })]) {
    expect((await issuesRoute.POST(post("/api/issues", issueForm(0, { photos: [f] })))).status).toBe(422);
  }
  expect(await db.issue.count()).toBe(0);
  const ok = await issuesRoute.POST(post("/api/issues", issueForm(0, { photos: [img("image/png"), img("image/webp")] })));
  expect(ok.status).toBe(201);
});

test("titre multiligne : espaces normalisés, sujet de l'email sur une ligne", async () => {
  const { sent, deps } = fake();
  await createIssue(A.tenant, undefined, { category: "AUTRE", title: "Fuite\n sous\r\n l'évier", description: "d", photos: [] }, deps);
  expect((await db.issue.findFirstOrThrow()).title).toBe("Fuite sous l'évier");
  expect(sent[0].subject).not.toMatch(/[\r\n]/);
});

test("un colocataire désactivé ne reçoit pas les emails du bailleur", async () => {
  const { sent, deps } = fake();
  const id = await open();
  const gone = await db.user.create({ data: { username: "parti", passwordHash: "x", role: "TENANT", active: false, email: "gone@x.fr", emailVerifiedAt: new Date() } });
  await linkTenant(A.lease.id, gone.id);
  await postMessage(A.owner, id, { body: "bonjour" }, deps);
  expect(sent).toHaveLength(1);
  expect(sent[0].to).not.toContain("gone@x.fr");
  expect(sent[0].to.length).toBeGreaterThan(0);
});

test("GET /api/issues (locataire) expose leaseSigned", async () => {
  as(A.tenant);
  expect((await (await issuesRoute.GET(new Request("http://x/api/issues"))).json()).leaseSigned).toBe(true);
  await db.lease.update({ where: { id: A.lease.id }, data: { lockedAt: null } });
  expect((await (await issuesRoute.GET(new Request("http://x/api/issues"))).json()).leaseSigned).toBe(false);
});

test("isolation : autre compte et autre bail du même compte → 404", async () => {
  const id = await open();
  const issue = await db.issue.create({ data: { leaseId: A.lease.id, authorId: A.tenant.id, category: "AUTRE", title: "t", description: "d" } });
  const photo = await db.issuePhoto.create({ data: { issueId: id, r2Key: "accounts/x/issues/p.jpg" } });
  // autre locataire du même compte, sur un autre bail
  const lease2 = await db.lease.create({ data: { conditions: {}, propertyId: (await db.property.findFirstOrThrow({ where: { accountId: A.accountId } })).id, lockedAt: new Date() } });
  const other = await db.user.create({ data: { username: "autre-loc", passwordHash: await bcrypt.hash("x", 4), role: "TENANT", email: "o@x.fr", emailVerifiedAt: new Date() } });
  await linkTenant(lease2.id, other.id);

  for (const who of [B.owner, B.tenant, other]) {
    as(who);
    for (const target of [id, issue.id]) {
      expect((await issueRoute.GET(new Request("http://x"), ctx(target))).status).toBe(404);
      expect((await issueRoute.PATCH(new Request("http://x", { method: "PATCH", body: JSON.stringify({ status: "RESOLU" }) }), ctx(target))).status).toBe(who.role === "OWNER" ? 404 : 403);
      expect((await messagesRoute.POST(post("/x", form({ body: "salut" })), ctx(target))).status).toBe(404);
    }
    expect((await photoRoute.GET(new Request("http://x"), ctx(photo.id))).status).toBe(404);
    const list = await (await issuesRoute.GET(new Request("http://x/api/issues"))).json().catch(() => null);
    expect(list?.issues ?? []).toHaveLength(0);
  }
  expect(await db.issueMessage.count()).toBe(0);
  expect((await db.issue.findUniqueOrThrow({ where: { id } })).status).toBe("OUVERT");
  as(A.tenant);
  expect((await photoRoute.GET(new Request("http://x"), ctx(photo.id))).status).toBe(302);
});

test("colocation : le second locataire voit le signalement et peut répondre", async () => {
  const id = await open();
  const second = await db.user.create({ data: { username: "coloc", passwordHash: await bcrypt.hash("x", 4), role: "TENANT", email: "c@x.fr", emailVerifiedAt: new Date() } });
  await linkTenant(A.lease.id, second.id);
  as(second);
  const list = await (await issuesRoute.GET(new Request("http://x/api/issues"))).json();
  expect(list.issues.map((i: { id: string }) => i.id)).toEqual([id]);
  expect((await messagesRoute.POST(post("/x", form({ body: "moi aussi" })), ctx(id))).status).toBe(201);
});

test("bailleur à plusieurs baux : GET /api/issues sans paramètre → tous ses biens", async () => {
  await db.accountMember.create({ data: { accountId: B.accountId, userId: A.owner.id } });
  as(A.tenant);
  await issuesRoute.POST(post("/api/issues", issueForm()));
  as(B.tenant);
  await issuesRoute.POST(post("/api/issues", issueForm()));
  as(A.owner);
  const r = await issuesRoute.GET(new Request("http://x/api/issues"));
  expect(r.status).toBe(200);
  expect((await r.json()).issues).toHaveLength(2);
});

test("limitation des emails", async () => {
  const { deps, sent, state } = fake();
  const { id } = await createIssue(A.tenant, undefined, { category: "FUITE", title: "t", description: "d", photos: [] }, deps);
  sent.length = 0;
  await db.issue.update({ where: { id }, data: { ownerMailedAt: null } });
  for (let i = 0; i < 10; i++) await postMessage(A.tenant, id, { body: `m${i}` }, deps);
  expect(sent).toHaveLength(1);
  expect(sent[0].subject).toBe("Nouveau message : t");
  state.now = new Date(state.now.getTime() + 61 * 60 * 1000);
  await postMessage(A.tenant, id, { body: "encore" }, deps);
  expect(sent).toHaveLength(2);
  // côté locataire : indépendant
  await postMessage(A.owner, id, { body: "réponse" }, deps);
  expect(sent).toHaveLength(3);
  expect(sent[2].to).toEqual([A.tenant.email]);
});

test("statut", async () => {
  const id = await open();
  as(A.tenant);
  const patch = (status: unknown) => issueRoute.PATCH(new Request("http://x", { method: "PATCH", body: JSON.stringify({ status }) }), ctx(id));
  expect((await patch("EN_COURS")).status).toBe(403);
  as(A.owner);
  expect((await patch("BIDON")).status).toBe(422);
  expect((await patch("EN_COURS")).status).toBe(200);
  const detail = await (await issueRoute.GET(new Request("http://x"), ctx(id))).json();
  expect(detail.status).toBe("EN_COURS");
  expect(detail.messages.at(-1)).toMatchObject({ body: "Statut : En cours", authorRole: null });
});

test("non lu", async () => {
  const id = await open();
  expect((await messagesRoute.POST(post("/x", form({ body: "bonjour" })), ctx(id))).status).toBe(201);
  as(A.owner);
  const unread = async () => (await (await issuesRoute.GET(new Request("http://x/api/issues"))).json()).issues[0].unread;
  expect(await unread()).toBe(true);
  const detail = await (await issueRoute.GET(new Request("http://x"), ctx(id))).json();
  expect(detail.messages).toHaveLength(1);
  expect(detail.messages[0]).toMatchObject({ authorRole: "TENANT", mine: false });
  expect(await unread()).toBe(false);
});

test("openIssues", async () => {
  const id = await open();
  as(A.owner);
  const count = async () => (await (await propertiesRoute()).json()).properties[0].openIssues;
  expect(await count()).toBe(1);
  await issueRoute.PATCH(new Request("http://x", { method: "PATCH", body: JSON.stringify({ status: "RESOLU" }) }), ctx(id));
  expect(await count()).toBe(0);
});
