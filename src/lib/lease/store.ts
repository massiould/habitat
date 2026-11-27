import type { Lease } from "@prisma/client";
import { db } from "../db";
import { HttpError } from "../http";
import type { LeaseConditions } from "./template";

export type LeaseView = Lease & {
  c: LeaseConditions;
  owner: Record<string, string>;
  tenant: Record<string, string>;
  fields: Record<string, string>;
};

export async function getLease(): Promise<LeaseView> {
  const l = await db.lease.findFirst();
  if (!l) throw new HttpError(404, "Aucun bail");
  const owner = (l.ownerFields ?? {}) as Record<string, string>;
  const tenant = (l.tenantFields ?? {}) as Record<string, string>;
  return { ...l, c: l.conditions as LeaseConditions, owner, tenant, fields: { ...owner, ...tenant } };
}

export const leaseContent = (l: LeaseView) => ({ conditions: l.c, ownerFields: l.owner, tenantFields: l.tenant });
