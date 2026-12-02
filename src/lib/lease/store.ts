import type { Lease } from "@prisma/client";
import { db } from "../db";
import { HttpError } from "../http";
import { leaseIdsOf, type Actor } from "../access";
import { leaseSections, type LeaseConditions } from "./template";

/** Un locataire du bail : son compte, son nom et les champs qu'il a saisis. */
export type TenantParty = { userId: string | null; name: string; fields: Record<string, string>; position: number };

export type LeaseView = Lease & {
  c: LeaseConditions;
  owner: Record<string, string>;
  tenant: Record<string, string>;
  propertyId: string;
  accountId: string;
  fields: Record<string, string>;
  /** locataires, triés par position (bail repris : un seul, avec Lease.tenantFields) */
  tenants: TenantParty[];
};

/** Bail repris de l'existant : ses champs locataire sont dans Lease.tenantFields. */
export const isLegacyLease = (l: Pick<Lease, "tenantFields">) => Object.keys((l.tenantFields ?? {}) as object).length > 0;

/** Vue d'un bail lu en base, sans contrôle d'accès (réservé aux appelants qui l'ont déjà fait). */
export async function loadLeaseView(id: string): Promise<LeaseView> {
  const l = await db.lease.findUnique({
    where: { id },
    include: { property: { select: { accountId: true } }, tenants: { include: { user: { select: { active: true } } }, orderBy: [{ position: "asc" }, { userId: "asc" }] } },
  });
  if (!l) throw new HttpError(404, "Aucun bail");
  const { property, tenants: rows, ...lease } = l;
  // bail repris : l'unique compte actif porte la signature locataire ; sinon indéterminé (null)
  const activeRows = rows.length === 1 ? rows : rows.filter((r) => r.user.active);
  const owner = (l.ownerFields ?? {}) as Record<string, string>;
  const tenant = (l.tenantFields ?? {}) as Record<string, string>;
  const c = l.conditions as LeaseConditions;
  const tenants: TenantParty[] = isLegacyLease(l)
    ? [{ userId: activeRows.length === 1 ? activeRows[0].userId : null, name: c.tenantName ?? "", fields: tenant, position: rows[0]?.position ?? 0 }]
    : rows.map((r) => ({ userId: r.userId, name: r.fullName, fields: (r.fields ?? {}) as Record<string, string>, position: r.position }));
  return { ...lease, c, owner, tenant, accountId: property.accountId, fields: { ...owner, ...tenant }, tenants };
}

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
  return loadLeaseView(id);
}

/**
 * Contenu signé du bail (empreinte SHA-256 des signatures). Le bail repris garde exactement
 * sa forme d'origine ; une nouvelle location inclut chaque locataire et la solidarité.
 */
export const leaseContent = (l: LeaseView) =>
  isLegacyLease(l)
    ? { conditions: l.c, ownerFields: l.owner, tenantFields: l.tenant }
    : { conditions: l.c, ownerFields: l.owner, tenants: l.tenants.map((t) => ({ name: t.name, fields: t.fields })), solidarity: l.solidarity };

/** Le locataire connecté parmi ceux du bail (bail repris : son seul locataire). */
export const tenantOf = (l: Pick<LeaseView, "tenants" | "tenantFields">, userId: string): TenantParty | undefined =>
  l.tenants.find((t) => t.userId === userId) ?? (isLegacyLease(l) && l.tenants.length === 1 ? l.tenants[0] : undefined);

/** Texte du bail tel qu'il sera signé. */
export const sectionsOf = (l: LeaseView) => leaseSections(l.c, l.owner, l.tenants, { solidarity: l.solidarity });

/** Entrée du rendu PDF du bail. */
export const pdfInput = (l: LeaseView) => ({ conditions: l.c, ownerFields: l.owner, tenants: l.tenants, solidarity: l.solidarity });
