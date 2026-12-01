import bcrypt from "bcryptjs";
import { randomInt } from "node:crypto";
import type { Role, User } from "@prisma/client";
import { db } from "./db";
import { getSession } from "./session";
import { HttpError } from "./http";
import { LEGACY_ACCOUNT_ID } from "./access";
import type { LeaseView } from "./lease/store";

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

/** Initiales des deux parties du bail (null si l'une manque). */
export async function partiesInitials(lease: Pick<LeaseView, "id" | "accountId">): Promise<{ OWNER: string | null; TENANT: string | null }> {
  const [owners, tenants] = await Promise.all([leaseOwners(lease), leaseTenants(lease.id)]);
  return {
    OWNER: owners.find((u) => u.initialsPng)?.initialsPng ?? null,
    TENANT: tenants.find((u) => u.initialsPng)?.initialsPng ?? null,
  };
}

export function checkInitialsImage(png: unknown): string {
  if (typeof png !== "string" || !png.startsWith("data:image/png;base64,") || png.length > 300_000)
    throw new HttpError(422, "Dessinez vos initiales");
  return png;
}

const ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";

export async function createTenantAccess(lease: LeaseView): Promise<{ username: string; password: string }> {
  if (lease.lockedAt) throw new HttpError(409, "Le bail est signé : l'accès locataire ne peut plus être remplacé");
  const username = `locataire-${String(randomInt(0, 10000)).padStart(4, "0")}`;
  const password = Array.from({ length: 12 }, () => ALPHABET[randomInt(0, ALPHABET.length)]).join("");
  const passwordHash = await hashPassword(password);
  await db.$transaction(async (tx) => {
    const old = (await tx.leaseTenant.findMany({ where: { leaseId: lease.id }, select: { userId: true } })).map((r) => r.userId);
    await tx.leaseTenant.deleteMany({ where: { leaseId: lease.id } });
    // un compte n'est supprimé que s'il n'est rattaché à aucun autre bail
    await tx.user.deleteMany({ where: { id: { in: old }, role: "TENANT", leaseTenancies: { none: {} } } });
    const user = await tx.user.create({ data: { username, passwordHash, role: "TENANT", mustChangePassword: true } });
    await tx.leaseTenant.create({ data: { leaseId: lease.id, userId: user.id } });
  });
  return { username, password };
}

export async function verifyTenantPassword(leaseId: string, password: string): Promise<boolean> {
  const tenants = await leaseTenants(leaseId);
  for (const t of tenants) if (await bcrypt.compare(password, t.passwordHash)) return true;
  return false;
}
