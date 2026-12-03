import type { Issue, IssueCategory, IssueStatus, User } from "@prisma/client";
import { createId } from "@paralleldrive/cuid2";
import { db } from "./db";
import { accountKey, leaseIdsOf, type Actor } from "./access";
import { leaseOwners, tenantContacts } from "./auth";
import { HttpError } from "./http";
import { getLease, loadLeaseView, type LeaseView } from "./lease/store";
import { putObject } from "./r2";
import { sendMail } from "./mail";
import { newIssueMail, newMessageMail, type IssueMailInput } from "./issue-mail";

export const ISSUE_CATEGORIES: Record<IssueCategory, string> = {
  FUITE: "Fuite d'eau",
  CHAUFFAGE: "Chauffage / eau chaude",
  ELECTROMENAGER: "Électroménager",
  ELECTRICITE: "Électricité",
  SERRURE: "Serrure / porte / fenêtre",
  AUTRE: "Autre",
};

export const ISSUE_STATUS: Record<IssueStatus, string> = { OUVERT: "Ouvert", EN_COURS: "En cours", RESOLU: "Résolu" };

const MAX_BYTES = 8 * 1024 * 1024;
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif" };
const MAIL_EVERY_MS = 3600 * 1000;
const TITLE_MAX = 120;
const TEXT_MAX = 4000;

export type UploadedImage = { bytes: Uint8Array; contentType: string };

/** Images d'un champ multipart : 422 si trop nombreuses, de type non accepté ou de plus de 8 Mo. */
export async function readImages(form: FormData, field: string, max: number): Promise<UploadedImage[]> {
  const files = form.getAll(field).filter((v): v is File => typeof v !== "string" && v.size > 0);
  if (files.length > max) throw new HttpError(422, max === 1 ? "Une seule photo par message" : `${max} photos au maximum`);
  const out: UploadedImage[] = [];
  for (const f of files) {
    if (!EXT[f.type]) throw new HttpError(422, "Photo : format non accepté (JPEG, PNG, WebP ou HEIC)");
    if (f.size > MAX_BYTES) throw new HttpError(422, "Photo trop lourde (8 Mo au maximum)");
    out.push({ bytes: new Uint8Array(await f.arrayBuffer()), contentType: f.type });
  }
  return out;
}

export type IssueDeps = {
  putObject: (k: string, b: Uint8Array | Buffer, t: string) => Promise<void>;
  sendMail: typeof sendMail;
  now: () => Date;
};
export const realIssueDeps: IssueDeps = { putObject, sendMail, now: () => new Date() };

const text = (v: unknown, max: number, what: string): string => {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s) throw new HttpError(422, `${what} requis`);
  if (s.length > max) throw new HttpError(422, `${what} trop long (${max} caractères au maximum)`);
  return s;
};

const newKey = (accountId: string, issueId: string, photoId: string, img: UploadedImage) =>
  accountKey(accountId, `issues/${issueId}/${photoId}.${EXT[img.contentType]}`);

async function storePhotos(deps: IssueDeps, accountId: string, issueId: string, imgs: UploadedImage[]) {
  const rows: { id: string; issueId: string; r2Key: string }[] = [];
  for (const img of imgs) {
    const id = createId();
    const r2Key = newKey(accountId, issueId, id, img);
    await deps.putObject(r2Key, img.bytes, img.contentType);
    rows.push({ id, issueId, r2Key });
  }
  return rows;
}

const propertyOf = (leaseId: string) =>
  db.lease.findUniqueOrThrow({ where: { id: leaseId }, select: { property: { select: { label: true, address: true } }, unit: { select: { label: true } } } });

async function mailInfo(lease: LeaseView, issue: Pick<Issue, "id" | "title">): Promise<IssueMailInput> {
  const { property } = await propertyOf(lease.id);
  return { issueId: issue.id, leaseId: lease.id, title: issue.title, propertyLabel: property.label, address: property.address };
}

/** Un échec d'envoi ne doit jamais faire échouer l'action : il est journalisé. */
async function trySend(deps: IssueDeps, to: string[], mail: { subject: string; text: string; html: string }): Promise<boolean> {
  const dest = [...new Set(to.map((e) => e.trim().toLowerCase()).filter(Boolean))];
  if (!dest.length) return false;
  try {
    await deps.sendMail({ to: dest, ...mail });
    return true;
  } catch (e) {
    console.error(e);
    return false;
  }
}

const nameOf = (lease: LeaseView, user: Pick<User, "id" | "role" | "username">) =>
  user.role === "OWNER" ? lease.c.ownerName?.trim() || user.username : lease.tenants.find((t) => t.userId === user.id)?.name?.trim() || user.username;

export async function createIssue(
  actor: User,
  leaseId: string | undefined,
  input: { category: unknown; title: unknown; description: unknown; photos: UploadedImage[] },
  deps: IssueDeps = realIssueDeps,
): Promise<{ id: string }> {
  if (actor.role !== "TENANT") throw new HttpError(403, "Accès refusé");
  const lease = await getLease(actor, leaseId);
  if (!lease.lockedAt) throw new HttpError(409, "Le bail n'est pas encore signé");
  if (typeof input.category !== "string" || !Object.hasOwn(ISSUE_CATEGORIES, input.category)) throw new HttpError(422, "Type de problème invalide");
  const category = input.category as IssueCategory;
  const title = text(input.title, TITLE_MAX, "Titre");
  const description = text(input.description, TEXT_MAX, "Description");
  if (input.photos.length > 5) throw new HttpError(422, "5 photos au maximum");

  const id = createId();
  const now = deps.now();
  const photos = await storePhotos(deps, lease.accountId, id, input.photos);
  await db.issue.create({
    data: {
      id,
      leaseId: lease.id,
      authorId: actor.id,
      category,
      title,
      description,
      createdAt: now,
      lastActivityAt: now,
      tenantSeenAt: now,
      photos: { create: photos.map(({ id: pid, r2Key }) => ({ id: pid, r2Key })) },
    },
  });

  const owners = await leaseOwners(lease);
  const info = { ...(await mailInfo(lease, { id, title })), authorName: nameOf(lease, actor) };
  const sent = await trySend(deps, owners.map((o) => o.email ?? ""), newIssueMail({ ...info, body: description }));
  if (sent) await db.issue.update({ where: { id }, data: { ownerMailedAt: now } });
  return { id };
}

/** Signalement d'un bail accessible à la personne, sinon 404 (aucune différence entre « absent » et « d'un autre »). */
export async function issueFor(actor: Actor, id: string) {
  const issue = await db.issue.findUnique({ where: { id }, include: { lease: { include: { property: true, unit: true } } } });
  if (!issue || !(await leaseIdsOf(actor)).includes(issue.leaseId)) throw new HttpError(404, "Signalement introuvable");
  return issue;
}

const seenField = (role: Actor["role"]) => (role === "OWNER" ? "ownerSeenAt" : "tenantSeenAt");

export async function listIssues(actor: Actor, leaseId?: string) {
  const ids = actor.role === "OWNER" && !leaseId ? await leaseIdsOf(actor) : [(await getLease(actor, leaseId)).id];
  const rows = await db.issue.findMany({
    where: { leaseId: { in: ids } },
    include: { lease: { include: { property: { select: { label: true } }, unit: { select: { label: true } } } } },
  });
  const key = seenField(actor.role);
  return rows
    .map((i) => ({
      id: i.id,
      leaseId: i.leaseId,
      propertyLabel: i.lease.property.label,
      unitLabel: i.lease.unit?.label ?? "",
      tenantNames: String((i.lease.conditions as { tenantName?: unknown } | null)?.tenantName ?? ""),
      category: i.category,
      title: i.title,
      status: i.status,
      createdAt: i.createdAt,
      lastActivityAt: i.lastActivityAt,
      unread: !i[key] || i.lastActivityAt > i[key]!,
    }))
    .sort((a, b) => Number(a.status === "RESOLU") - Number(b.status === "RESOLU") || b.lastActivityAt.getTime() - a.lastActivityAt.getTime());
}

export async function issueDetail(actor: Actor, id: string, deps: Pick<IssueDeps, "now"> = realIssueDeps) {
  const issue = await issueFor(actor, id);
  const [messages, photos, lease] = await Promise.all([
    db.issueMessage.findMany({ where: { issueId: id }, include: { photos: { select: { id: true } } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
    db.issuePhoto.findMany({ where: { issueId: id, messageId: null }, select: { id: true }, orderBy: { createdAt: "asc" } }),
    loadLeaseView(issue.leaseId),
  ]);
  const authorIds = [...new Set([issue.authorId, ...messages.map((m) => m.authorId).filter((x): x is string => !!x)])];
  const users = await db.user.findMany({ where: { id: { in: authorIds } }, select: { id: true, role: true, username: true } });
  const name = (uid: string | null) => {
    const u = users.find((x) => x.id === uid);
    return u ? nameOf(lease, u) : "";
  };
  await db.issue.update({ where: { id }, data: { [seenField(actor.role)]: deps.now() } });
  return {
    id: issue.id,
    leaseId: issue.leaseId,
    propertyLabel: issue.lease.property.label,
    address: issue.lease.property.address,
    unitLabel: issue.lease.unit?.label ?? "",
    category: issue.category,
    title: issue.title,
    description: issue.description,
    status: issue.status,
    createdAt: issue.createdAt,
    lastActivityAt: issue.lastActivityAt,
    authorName: name(issue.authorId),
    photoIds: photos.map((p) => p.id),
    messages: messages.map((m) => ({
      id: m.id,
      authorRole: m.authorRole,
      authorName: m.authorId ? name(m.authorId) : "",
      body: m.body,
      createdAt: m.createdAt,
      photoIds: m.photos.map((p) => p.id),
      mine: m.authorId === actor.id,
    })),
  };
}

export async function postMessage(
  actor: User,
  id: string,
  input: { body: unknown; photo?: UploadedImage },
  deps: IssueDeps = realIssueDeps,
): Promise<{ id: string }> {
  const issue = await issueFor(actor, id);
  const body = typeof input.body === "string" ? input.body.trim() : "";
  if (!body && !input.photo) throw new HttpError(422, "Écrivez un message ou joignez une photo");
  if (body.length > TEXT_MAX) throw new HttpError(422, `Message trop long (${TEXT_MAX} caractères au maximum)`);
  const lease = await loadLeaseView(issue.leaseId);
  const now = deps.now();
  const messageId = createId();
  const photos = await storePhotos(deps, lease.accountId, id, input.photo ? [input.photo] : []);
  await db.$transaction([
    db.issueMessage.create({
      data: { id: messageId, issueId: id, authorId: actor.id, authorRole: actor.role, body, createdAt: now, photos: { create: photos.map(({ id: pid, r2Key }) => ({ id: pid, issueId: id, r2Key })) } },
    }),
    db.issue.update({ where: { id }, data: { lastActivityAt: now, [seenField(actor.role)]: now } }),
  ]);

  // au plus un email par heure, par signalement et par côté ; la place est réservée avant l'envoi
  const mailedField = actor.role === "OWNER" ? "tenantMailedAt" : "ownerMailedAt";
  const previous = issue[mailedField];
  const claim = await db.issue.updateMany({
    where: { id, OR: [{ [mailedField]: null }, { [mailedField]: { lt: new Date(now.getTime() - MAIL_EVERY_MS) } }] },
    data: { [mailedField]: now },
  });
  if (claim.count === 1) {
    const to = actor.role === "OWNER" ? (await tenantContacts(lease)).map((t) => t.email) : (await leaseOwners(lease)).map((o) => o.email ?? "");
    const info = { ...(await mailInfo(lease, issue)), authorName: nameOf(lease, actor), body: body || undefined };
    const sent = await trySend(deps, to, newMessageMail(info));
    if (!sent) await db.issue.update({ where: { id }, data: { [mailedField]: previous } });
  }
  return { id: messageId };
}

export async function setStatus(actor: Actor, id: string, status: unknown, deps: Pick<IssueDeps, "now"> = realIssueDeps): Promise<void> {
  const issue = await issueFor(actor, id);
  if (actor.role !== "OWNER") throw new HttpError(403, "Accès refusé");
  if (typeof status !== "string" || !Object.hasOwn(ISSUE_STATUS, status)) throw new HttpError(422, "Statut invalide");
  const s = status as IssueStatus;
  if (s === issue.status) return;
  const now = deps.now();
  await db.$transaction([
    db.issueMessage.create({ data: { issueId: id, authorId: null, authorRole: null, body: `Statut : ${ISSUE_STATUS[s]}`, createdAt: now } }),
    db.issue.update({ where: { id }, data: { status: s, lastActivityAt: now, ownerSeenAt: now } }),
  ]);
}

/** Signalements non résolus, par bien. */
export async function openIssueCounts(propertyIds: string[]): Promise<Record<string, number>> {
  const rows = await db.issue.findMany({ where: { status: { not: "RESOLU" }, lease: { propertyId: { in: propertyIds } } }, select: { lease: { select: { propertyId: true } } } });
  const out: Record<string, number> = Object.fromEntries(propertyIds.map((p) => [p, 0]));
  for (const r of rows) out[r.lease.propertyId]++;
  return out;
}
