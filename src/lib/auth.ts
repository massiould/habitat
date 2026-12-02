import bcrypt from "bcryptjs";
import { randomInt } from "node:crypto";
import type { Prisma, Role, User } from "@prisma/client";
import { db } from "./db";
import { getSession } from "./session";
import { HttpError } from "./http";
import { LEGACY_ACCOUNT_ID } from "./access";
import { isLegacyLease, type LeaseView } from "./lease/store";

export const hashPassword = (p: string) => bcrypt.hash(p, 10);

export async function ensureOwner(): Promise<void> {
  const username = process.env.OWNER_USERNAME;
  const password = process.env.OWNER_PASSWORD;
  if (!username || !password) throw new Error("OWNER_USERNAME/OWNER_PASSWORD manquants");
  const existing = await db.user.findUnique({ where: { username } });
  let user = existing;
  if (!existing || !(await bcrypt.compare(password, existing.passwordHash))) {
    const passwordHash = await hashPassword(password);
    user = await db.user.upsert({
      where: { username },
      create: { username, passwordHash, role: "OWNER" },
      update: { passwordHash, role: "OWNER", active: true },
    });
  }
  // le bailleur configuré rejoint le compte repris de l'existant, s'il existe
  if (user && (await db.account.findUnique({ where: { id: LEGACY_ACCOUNT_ID } }))) {
    await db.accountMember.upsert({
      where: { accountId_userId: { accountId: LEGACY_ACCOUNT_ID, userId: user.id } },
      create: { accountId: LEGACY_ACCOUNT_ID, userId: user.id },
      update: {},
    });
  }
}

export async function verifyCredentials(username: string, password: string): Promise<User | null> {
  const id = username.trim();
  // le locataire peut aussi se connecter avec son email vérifié
  const user =
    (await db.user.findUnique({ where: { username: id } })) ??
    (id.includes("@") ? await db.user.findFirst({ where: { email: id.toLowerCase(), emailVerifiedAt: { not: null } } }) : null);
  if (!user || !user.active) return null;
  return (await bcrypt.compare(password, user.passwordHash)) ? user : null;
}

/** Le locataire doit vérifier son email et choisir son mot de passe avant d'accéder au reste. */
export const needsOnboarding = (u: Pick<User, "role" | "mustChangePassword" | "emailVerifiedAt">) =>
  u.role === "TENANT" && (u.mustChangePassword || !u.emailVerifiedAt);

/** Utilisateur connecté, même si sa première connexion n'est pas terminée. */
export async function requireUser(): Promise<User> {
  const s = await getSession();
  if (!s.userId) throw new HttpError(401, "Non connecté");
  const user = await db.user.findUnique({ where: { id: s.userId } });
  if (!user || !user.active) throw new HttpError(401, "Non connecté");
  return user;
}

export async function requireRole(...roles: Role[]): Promise<User> {
  const user = await requireUser();
  if (!roles.includes(user.role)) throw new HttpError(403, "Accès refusé");
  if (needsOnboarding(user)) throw new HttpError(403, "ONBOARDING");
  return user;
}

/** Locataires actifs du bail. */
export async function leaseTenants(leaseId: string): Promise<User[]> {
  const rows = await db.leaseTenant.findMany({ where: { leaseId, user: { active: true } }, include: { user: true }, orderBy: { userId: "asc" } });
  return rows.map((r) => r.user);
}

/** Membres actifs du compte du bail, le bailleur configuré (OWNER_USERNAME) en premier. */
export async function leaseOwners(lease: Pick<LeaseView, "accountId">): Promise<User[]> {
  const rows = await db.accountMember.findMany({ where: { accountId: lease.accountId, user: { active: true } }, include: { user: true }, orderBy: { userId: "asc" } });
  const name = process.env.OWNER_USERNAME;
  return rows.map((r) => r.user).sort((x, y) => Number(y.username === name) - Number(x.username === name));
}

/** Initiales du bailleur et de chaque locataire, dans l'ordre de lease.tenants (null si manquantes). */
export async function partiesInitials(lease: Pick<LeaseView, "accountId" | "tenants">): Promise<{ OWNER: string | null; TENANTS: (string | null)[] }> {
  const ids = lease.tenants.map((t) => t.userId).filter((id): id is string => !!id);
  const [owners, users] = await Promise.all([
    leaseOwners(lease),
    db.user.findMany({ where: { id: { in: ids }, active: true }, select: { id: true, initialsPng: true } }),
  ]);
  return {
    OWNER: owners.find((u) => u.initialsPng)?.initialsPng ?? null,
    TENANTS: lease.tenants.map((t) => users.find((u) => u.id === t.userId)?.initialsPng ?? null),
  };
}

/** Initiales de toutes les parties données (au moins un locataire). */
export const allInitials = (ini: { OWNER: string | null; TENANTS: (string | null)[] }) =>
  !!ini.OWNER && ini.TENANTS.length > 0 && ini.TENANTS.every(Boolean);

/** Message 409 quand des initiales manquent : nomme les locataires concernés s'ils sont plusieurs. */
export function missingInitialsMessage(lease: Pick<LeaseView, "tenants">, ini: { OWNER: string | null; TENANTS: (string | null)[] }): string {
  if (!ini.OWNER) return "Ajoutez d'abord vos initiales (tableau de bord)";
  if (lease.tenants.length <= 1) return "Le locataire doit d'abord ajouter ses initiales";
  const names = lease.tenants.filter((_, i) => !ini.TENANTS[i]).map((t) => t.name || "locataire");
  return `En attente des initiales de : ${names.join(", ")}`;
}

export type TenantContact = { userId: string | null; name: string; email: string; fields: Record<string, string> };

/** Email de chaque locataire : celui vérifié sur son compte, sinon celui saisi dans le bail (vide si aucun). */
export async function tenantContacts(lease: Pick<LeaseView, "tenants">): Promise<TenantContact[]> {
  const ids = lease.tenants.map((t) => t.userId).filter((id): id is string => !!id);
  const users = await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true, emailVerifiedAt: true } });
  return lease.tenants.map((t) => {
    const u = users.find((x) => x.id === t.userId);
    const email = (u?.emailVerifiedAt ? u.email : null) ?? t.fields.tenantEmail ?? u?.email ?? "";
    return { userId: t.userId, name: t.name, email: email.trim().toLowerCase(), fields: t.fields };
  });
}

/** Locataires du bail et état de leur compte (forme de GET /api/lease/tenants). */
export async function tenantAccounts(lease: Pick<LeaseView, "tenants">) {
  const ids = lease.tenants.map((t) => t.userId).filter((id): id is string => !!id);
  const users = await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true, emailVerifiedAt: true, mustChangePassword: true } });
  return lease.tenants.map((t) => {
    const u = users.find((x) => x.id === t.userId);
    return {
      userId: t.userId,
      name: t.name,
      email: (u?.emailVerifiedAt ? u.email : null) ?? t.fields.tenantEmail ?? u?.email ?? "",
      emailVerified: !!u?.emailVerifiedAt,
      ownPassword: !!u && !u.mustChangePassword,
    };
  });
}

export function checkInitialsImage(png: unknown): string {
  if (typeof png !== "string" || !png.startsWith("data:image/png;base64,") || png.length > 300_000)
    throw new HttpError(422, "Dessinez vos initiales");
  return png;
}

const ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MAX_USERNAME_DRAWS = 20;

type Tx = Prisma.TransactionClient;

const newPassword = () => Array.from({ length: 12 }, () => ALPHABET[randomInt(0, ALPHABET.length)]).join("");

/** Identifiant « locataire-XXXX » libre (nouveau tirage en cas de collision). */
async function freeUsername(tx: Tx): Promise<string> {
  for (let i = 0; i < MAX_USERNAME_DRAWS; i++) {
    const username = `locataire-${String(randomInt(0, 10000)).padStart(4, "0")}`;
    if (!(await tx.user.findUnique({ where: { username }, select: { id: true } }))) return username;
  }
  throw new HttpError(500, "Aucun identifiant libre : réessayez");
}

/** Noms dans l'ordre : « A », « A et B », « A, B et C ». */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} et ${names[names.length - 1]}`;
}

/** Verrouille la liste des locataires du bail et renvoie le bail relu (409 s'il est signé). */
async function lockTenants(tx: Tx, leaseId: string, message: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`tenants:${leaseId}`}))`;
  const l = await tx.lease.findUniqueOrThrow({
    where: { id: leaseId },
    include: { property: { select: { rentalMode: true } }, tenants: { include: { user: true }, orderBy: [{ position: "asc" }, { userId: "asc" }] } },
  });
  if (l.lockedAt) throw new HttpError(409, message);
  return l;
}

/**
 * Recalcule conditions.tenantName d'après les locataires et efface les signatures du bail.
 * Un rattachement sans nom (antérieur à l'étape 2) prend d'abord le nom actuel du bail.
 */
async function syncTenants(tx: Tx, leaseId: string): Promise<void> {
  const l = await tx.lease.findUniqueOrThrow({ where: { id: leaseId }, select: { conditions: true } });
  const c = (l.conditions ?? {}) as Record<string, unknown>;
  const rows = await tx.leaseTenant.findMany({ where: { leaseId }, orderBy: [{ position: "asc" }, { userId: "asc" }] });
  const blank = rows.filter((r) => !r.fullName.trim());
  const current = typeof c.tenantName === "string" ? c.tenantName.trim() : "";
  if (blank.length === 1 && current && rows.length > 1) {
    await tx.leaseTenant.update({ where: { leaseId_userId: { leaseId, userId: blank[0].userId } }, data: { fullName: current } });
    blank[0].fullName = current;
  }
  const names = rows.map((r) => r.fullName.trim()).filter(Boolean);
  if (names.length || rows.length === 0) await tx.lease.update({ where: { id: leaseId }, data: { conditions: { ...c, tenantName: joinNames(names) } } });
  await tx.signature.deleteMany({ where: { docType: "LEASE", docId: leaseId, phase: null } });
  // la liste des locataires change : leurs signatures de l'état des lieux d'entrée ne valent plus
  const inv = await tx.inventory.findFirst({ where: { leaseId }, select: { id: true, entreeLockedAt: true } });
  if (inv && !inv.entreeLockedAt) await tx.signature.deleteMany({ where: { docType: "INVENTORY", docId: inv.id, phase: "ENTREE" } });
}

export type Invitation = { userId: string; username: string | null; password: string | null; existing: boolean };

/**
 * Invite un locataire sur le bail. Un locataire actif dont l'email est vérifié est rattaché tel quel ;
 * sinon un compte est créé avec un mot de passe provisoire. Aucun locataire existant n'est supprimé.
 */
export async function inviteTenant(lease: Pick<LeaseView, "id">, input: { fullName: unknown; email: unknown }): Promise<Invitation> {
  const fullName = typeof input?.fullName === "string" ? input.fullName.trim() : "";
  const email = typeof input?.email === "string" ? input.email.trim().toLowerCase() : "";
  if (!fullName || fullName.length > 120) throw new HttpError(422, "Indiquez le nom du locataire (120 caractères au plus)");
  if (!EMAIL_RE.test(email) || email.length > 200) throw new HttpError(422, "Adresse email invalide");
  const password = newPassword();
  const passwordHash = await hashPassword(password);
  return db.$transaction(async (tx) => {
    const l = await lockTenants(tx, lease.id, "Le bail est signé : la liste des locataires ne change plus");
    if ((l.property.rentalMode === "CHAMBRES" || l.unitId) && l.tenants.length > 0) throw new HttpError(409, "Une chambre se loue à un seul locataire");
    if (isLegacyLease(l) && l.tenants.length > 0) throw new HttpError(409, "Ce bail repris garde son locataire actuel");
    const taken = l.tenants.some(
      (t) => (t.user.email ?? "").toLowerCase() === email || String((t.fields as Record<string, unknown>)?.tenantEmail ?? "").trim().toLowerCase() === email,
    );
    if (taken) throw new HttpError(409, "Cette adresse est déjà celle d'un locataire du bail");
    const found = await tx.user.findFirst({ where: { role: "TENANT", active: true, email, emailVerifiedAt: { not: null } }, select: { id: true } });
    if (found && l.tenants.some((t) => t.userId === found.id)) throw new HttpError(409, "Cette adresse est déjà celle d'un locataire du bail");
    let result: Invitation;
    if (found) result = { userId: found.id, username: null, password: null, existing: true };
    else {
      const username = await freeUsername(tx);
      const user = await tx.user.create({ data: { username, passwordHash, role: "TENANT", mustChangePassword: true, email } });
      result = { userId: user.id, username, password, existing: false };
    }
    const position = Math.max(0, ...l.tenants.map((t) => t.position)) + 1;
    await tx.leaseTenant.create({ data: { leaseId: l.id, userId: result.userId, fullName, position, fields: { tenantEmail: email } } });
    await syncTenants(tx, l.id);
    return result;
  });
}

/** Retire un locataire du bail ; son compte n'est supprimé que s'il n'a aucun autre rattachement. */
export async function removeTenant(lease: Pick<LeaseView, "id">, userId: unknown): Promise<void> {
  await db.$transaction(async (tx) => {
    const l = await lockTenants(tx, lease.id, "Le bail est signé : la liste des locataires ne change plus");
    const t = l.tenants.find((x) => x.userId === userId);
    if (!t) throw new HttpError(404, "Locataire introuvable");
    await tx.leaseTenant.delete({ where: { leaseId_userId: { leaseId: l.id, userId: t.userId } } });
    await tx.user.deleteMany({ where: { id: t.userId, role: "TENANT", leaseTenancies: { none: {} }, accountMemberships: { none: {} } } });
    await syncTenants(tx, l.id);
  });
}

/**
 * Nouveau mot de passe provisoire pour un locataire du bail. Ne supprime rien.
 * Refusé pour un compte rattaché à un bail d'un autre compte bailleur : son accès ne regarde pas ce bailleur.
 */
export async function resetTenantPassword(lease: Pick<LeaseView, "id" | "accountId">, userId: unknown): Promise<{ username: string; password: string }> {
  const password = newPassword();
  const passwordHash = await hashPassword(password);
  return db.$transaction(async (tx) => {
    const l = await lockTenants(tx, lease.id, "Le bail est signé : l'accès locataire ne peut plus être remplacé");
    const t = l.tenants.find((x) => x.userId === userId);
    if (!t) throw new HttpError(404, "Locataire introuvable");
    const elsewhere = await tx.leaseTenant.count({ where: { userId: t.userId, lease: { property: { accountId: { not: lease.accountId } } } } });
    if (elsewhere) throw new HttpError(409, "Ce locataire a un compte utilisé pour une autre location : lui seul peut changer son mot de passe");
    await tx.user.update({ where: { id: t.userId }, data: { passwordHash, mustChangePassword: true } });
    return { username: t.user.username, password };
  });
}

/** Vérifie le mot de passe personnel de ce locataire (signature sur place). */
export async function verifyTenantPassword(userId: string, password: string): Promise<boolean> {
  const t = await db.user.findUnique({ where: { id: userId } });
  if (!t || t.role !== "TENANT" || !t.active) return false;
  return bcrypt.compare(password, t.passwordHash);
}
