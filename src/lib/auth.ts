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
  const user = await db.user.findUnique({ where: { username: username.trim() } });
  if (!user || !user.active) return null;
  return (await bcrypt.compare(password, user.passwordHash)) ? user : null;
}

export async function requireRole(...roles: Role[]): Promise<User> {
  const s = await getSession();
  if (!s.userId) throw new HttpError(401, "Non connecté");
  const user = await db.user.findUnique({ where: { id: s.userId } });
  if (!user || !user.active) throw new HttpError(401, "Non connecté");
  if (!roles.includes(user.role)) throw new HttpError(403, "Accès refusé");
  return user;
}

const ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";

export async function createTenantAccess(): Promise<{ username: string; password: string }> {
  const username = `locataire-${String(randomInt(0, 10000)).padStart(4, "0")}`;
  const password = Array.from({ length: 12 }, () => ALPHABET[randomInt(0, ALPHABET.length)]).join("");
  const passwordHash = await hashPassword(password);
  await db.$transaction([
    db.user.deleteMany({ where: { role: "TENANT" } }),
    db.user.create({ data: { username, passwordHash, role: "TENANT" } }),
  ]);
  return { username, password };
}

export async function verifyTenantPassword(password: string): Promise<boolean> {
  const t = await db.user.findFirst({ where: { role: "TENANT", active: true } });
  return !!t && (await bcrypt.compare(password, t.passwordHash));
}
