import type { User } from "@prisma/client";
import { db } from "./db";

export const LEGACY_ACCOUNT_ID = "acc_legacy";

export type Actor = Pick<User, "id" | "role">;

/** Comptes dont la personne est membre. */
export async function accountIdsOf(userId: string): Promise<string[]> {
  const rows = await db.accountMember.findMany({ where: { userId }, select: { accountId: true } });
  return rows.map((r) => r.accountId);
}

/** Baux accessibles : ceux des biens de ses comptes (bailleur) ou ceux où il est locataire. */
export async function leaseIdsOf(actor: Actor): Promise<string[]> {
  if (actor.role === "OWNER") {
    const rows = await db.lease.findMany({
      where: { property: { account: { members: { some: { userId: actor.id } } } } },
      select: { id: true },
      orderBy: { id: "asc" },
    });
    return rows.map((r) => r.id);
  }
  const rows = await db.leaseTenant.findMany({ where: { userId: actor.id }, select: { leaseId: true }, orderBy: { leaseId: "asc" } });
  return rows.map((r) => r.leaseId);
}

/** Clé de stockage d'un nouvel objet, rangée sous le compte propriétaire. */
export const accountKey = (accountId: string, key: string) => `accounts/${accountId}/${key}`;
