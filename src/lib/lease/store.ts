import type { Lease } from "@prisma/client";
import { db } from "../db";
import { HttpError } from "../http";
import { leaseIdsOf, type Actor } from "../access";
import type { LeaseConditions } from "./template";

export type LeaseView = Lease & {
  c: LeaseConditions;
  owner: Record<string, string>;
  tenant: Record<string, string>;
  propertyId: string;
  accountId: string;
  fields: Record<string, string>;
};

/** Bail accessible à la personne : filtré par son compte (bailleur) ou son rattachement (locataire). */
export async function getLease(actor: Actor, leaseId?: string): Promise<LeaseView> {
  const ids = await leaseIdsOf(actor);
  let id: string;
  if (leaseId) {
    if (!ids.includes(leaseId)) throw new HttpError(404, "Aucun bail");
    id = leaseId;
  } else if (ids.length === 0) throw new HttpError(404, "Aucun bail");
  else if (ids.length > 1) throw new HttpError(409, "Plusieurs baux : précisez lequel");
  else id = ids[0];
  const l = await db.lease.findUnique({ where: { id }, include: { property: { select: { accountId: true } } } });
  if (!l) throw new HttpError(404, "Aucun bail");
  const { property, ...lease } = l;
  const owner = (l.ownerFields ?? {}) as Record<string, string>;
  const tenant = (l.tenantFields ?? {}) as Record<string, string>;
  return { ...lease, c: l.conditions as LeaseConditions, owner, tenant, accountId: property.accountId, fields: { ...owner, ...tenant } };
}

export const leaseContent = (l: LeaseView) => ({ conditions: l.c, ownerFields: l.owner, tenantFields: l.tenant });
