import type { Inventory, Lease, User } from "@prisma/client";
import { createId } from "@paralleldrive/cuid2";
import { db } from "@/lib/db";
import bcrypt from "bcryptjs";
import { session } from "./session-state";
import example from "../private/seed.example.json";
import { LEGACY_ACCOUNT_ID } from "@/lib/access";
import type { LeaseView } from "@/lib/lease/store";
import type { LeaseConditions } from "@/lib/lease/template";
import { INVENTORY_STRUCTURE, initialValues } from "@/lib/inventory/template";

export { session };
export function as(user: User) {
  session.userId = user.id;
  session.role = user.role;
}

/** Compte complet et indépendant : bailleur membre, bien, bail, état des lieux, locataire lié. */
export async function makeAccount(
  label: string,
): Promise<{ accountId: string; owner: User; tenant: User; lease: Lease; inventory: Inventory; password: string }> {
  const n = createId().slice(0, 8);
  const passwordHash = await bcrypt.hash(`pw-${label}`, 4);
  const account = await db.account.create({ data: { name: `Compte ${label}`, billingExempt: true } });
  const owner = await db.user.create({ data: { username: `bailleur-${label}-${n}`, passwordHash, role: "OWNER", email: `b-${label}-${n}@x.fr`, emailVerifiedAt: new Date() } });
  await db.accountMember.create({ data: { accountId: account.id, userId: owner.id } });
  const property = await db.property.create({ data: { accountId: account.id, label: `Bien ${label}`, address: `${label} rue du Test` } });
  const lease = await db.lease.create({
    data: {
      conditions: { ...example.conditions, ownerName: `Bailleur ${label}`, tenantName: `Locataire ${label}` },
      propertyId: property.id,
    },
  });
  const inventory = await db.inventory.create({ data: { leaseId: lease.id, structure: INVENTORY_STRUCTURE, values: initialValues() } });
  const tenant = await db.user.create({ data: { username: `locataire-${label}-${n}`, passwordHash, role: "TENANT", email: `t-${label}-${n}@x.fr`, emailVerifiedAt: new Date() } });
  await db.leaseTenant.create({ data: { leaseId: lease.id, userId: tenant.id } });
  return { accountId: account.id, owner, tenant, lease, inventory, password: `pw-${label}` };
}

/** Vue d'un bail lue directement en base (pour appeler les fonctions qui reçoivent une LeaseView). */
export async function viewOf(leaseId: string): Promise<LeaseView> {
  const { property, ...l } = await db.lease.findUniqueOrThrow({ where: { id: leaseId }, include: { property: true } });
  const owner = (l.ownerFields ?? {}) as Record<string, string>;
  const tenant = (l.tenantFields ?? {}) as Record<string, string>;
  return { ...l, c: l.conditions as LeaseConditions, owner, tenant, accountId: property.accountId, fields: { ...owner, ...tenant } };
}

/** Rattache un locataire à un bail. */
export async function linkTenant(leaseId: string, userId: string) {
  await db.leaseTenant.create({ data: { leaseId, userId } });
}

/** Rattache un bailleur au compte historique créé par seed(). */
export async function linkOwner(userId: string, accountId = LEGACY_ACCOUNT_ID) {
  await db.accountMember.upsert({ where: { accountId_userId: { accountId, userId } }, create: { accountId, userId }, update: {} });
}
