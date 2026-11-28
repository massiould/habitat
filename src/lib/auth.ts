import bcrypt from "bcryptjs";
import { randomInt } from "node:crypto";
import type { Role, User } from "@prisma/client";
import { db } from "./db";
import { getSession } from "./session";
import { HttpError } from "./http";

export const hashPassword = (p: string) => bcrypt.hash(p, 10);

export async function ensureOwner(): Promise<void> {
  const username = process.env.OWNER_USERNAME;
  const password = process.env.OWNER_PASSWORD;
  if (!username || !password) throw new Error("OWNER_USERNAME/OWNER_PASSWORD manquants");
  const existing = await db.user.findUnique({ where: { username } });
  if (existing && (await bcrypt.compare(password, existing.passwordHash))) return;
  const passwordHash = await hashPassword(password);
  await db.user.upsert({
    where: { username },
    create: { username, passwordHash, role: "OWNER" },
    update: { passwordHash, role: "OWNER", active: true },
  });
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

/** Compte bailleur configuré (OWNER_USERNAME), sinon le premier compte bailleur actif. */
export async function ownerUser(): Promise<User | null> {
  const name = process.env.OWNER_USERNAME;
  return (name ? await db.user.findUnique({ where: { username: name } }) : null) ?? db.user.findFirst({ where: { role: "OWNER", active: true } });
}

/** Initiales des deux parties (null si l'une manque). */
export async function partiesInitials(): Promise<{ OWNER: string | null; TENANT: string | null }> {
  const [o, t] = await Promise.all([
    // plusieurs comptes bailleur peuvent exister (identifiant changé) : n'importe lequel ayant des initiales
    db.user.findFirst({ where: { role: "OWNER", active: true, initialsPng: { not: null } }, select: { initialsPng: true } }),
    db.user.findFirst({ where: { role: "TENANT", active: true }, select: { initialsPng: true } }),
  ]);
  return { OWNER: o?.initialsPng ?? null, TENANT: t?.initialsPng ?? null };
}

export function checkInitialsImage(png: unknown): string {
  if (typeof png !== "string" || !png.startsWith("data:image/png;base64,") || png.length > 300_000)
    throw new HttpError(422, "Dessinez vos initiales");
  return png;
}

const ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";

export async function createTenantAccess(): Promise<{ username: string; password: string }> {
  const username = `locataire-${String(randomInt(0, 10000)).padStart(4, "0")}`;
  const password = Array.from({ length: 12 }, () => ALPHABET[randomInt(0, ALPHABET.length)]).join("");
  const passwordHash = await hashPassword(password);
  await db.$transaction([
    db.user.deleteMany({ where: { role: "TENANT" } }),
    db.user.create({ data: { username, passwordHash, role: "TENANT", mustChangePassword: true } }),
  ]);
  return { username, password };
}

export async function verifyTenantPassword(password: string): Promise<boolean> {
  const t = await db.user.findFirst({ where: { role: "TENANT", active: true } });
  return !!t && (await bcrypt.compare(password, t.passwordHash));
}
