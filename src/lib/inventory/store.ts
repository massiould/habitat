import type { Inventory } from "@prisma/client";
import { db } from "../db";
import { HttpError } from "../http";
import { roomTitle, type InventoryStructure } from "./template";
import type { LeaseConditions } from "../lease/template";
import { getLease, type TenantParty } from "../lease/store";
import type { Actor } from "../access";

export type InventoryView = Inventory & {
  s: InventoryStructure;
  v: Record<string, string>;
  c: LeaseConditions;
  accountId: string;
  /** locataires du bail (voir LeaseView.tenants) */
  tenants: TenantParty[];
  /** email du bailleur saisi dans le bail */
  ownerEmail: string;
};

export async function getInventory(actor: Actor, leaseId?: string): Promise<InventoryView> {
  const lease = await getLease(actor, leaseId);
  const inv = await db.inventory.findFirst({ where: { leaseId: lease.id } });
  if (!inv) throw new HttpError(404, "Aucun état des lieux");
  return { ...inv, s: inv.structure as InventoryStructure, v: (inv.values ?? {}) as Record<string, string>, c: lease.c, accountId: lease.accountId, tenants: lease.tenants, ownerEmail: lease.owner.ownerEmail ?? "" };
}

export const roomTitles = (inv: InventoryView) =>
  Object.fromEntries(inv.s.rooms.map((r) => [r.key, roomTitle(r, inv.c.parkingNumber)]));

const GRADE = /^(N|B|U|M)?$/;

/** Valide une clé de saisie pour la phase d'entrée. Retourne un message d'erreur ou null. */
export function validateEntreeKey(s: InventoryStructure, key: string, value: string): string | null {
  const parts = key.split(".");
  const [kind] = parts;
  const ok = (cond: boolean) => (cond ? null : `Clé invalide : ${key}`);
  const idx = (x: string, n: number) => /^\d+$/.test(x) && Number(x) < n;
  switch (kind) {
    case "ident":
      return ok(parts.length === 2 && ["type", "datetime", "heating"].includes(parts[1]));
    case "parties":
      return ok(parts.length === 2 && ["ownerRep", "tenantRep", "ownerContact", "tenantContact"].includes(parts[1]));
    case "meter":
      return ok(parts.length === 3 && idx(parts[1], s.meters.length) && ["number", "entree"].includes(parts[2]));
    case "key":
      return ok(parts.length === 3 && idx(parts[1], s.keys.length) && ["entree", "obs"].includes(parts[2]));
    case "room": {
      const room = s.rooms.find((r) => r.key === parts[1]);
      if (parts.length !== 4 || !room) return `Clé invalide : ${key}`;
      const rowOk = parts[2] === "extra" || idx(parts[2], room.elements.length);
      const fieldOk = ["nature", "entree", "obs"].includes(parts[3]) || (parts[2] === "extra" && parts[3] === "label");
      if (!rowOk || !fieldOk) return `Clé invalide : ${key}`;
      return parts[3] === "entree" && !GRADE.test(value) ? "État invalide (N, B, U ou M)" : null;
    }
    case "furn": {
      if (parts.length !== 3 || !s.furniture.some((f) => f.key === parts[1]) || !["qty", "entree", "obs"].includes(parts[2]))
        return `Clé invalide : ${key}`;
      return parts[2] === "entree" && !GRADE.test(value) ? "État invalide (N, B, U ou M)" : null;
    }
    case "general":
      return ok(key === "general.obs");
    case "sign":
      return ok(key === "sign.entree.place" || key === "sign.entree.date");
    default:
      return `Clé invalide : ${key}`;
  }
}

/** Contenu signé de l'état des lieux d'entrée (empreinte SHA-256 des signatures). */
export async function inventoryContent(inv: InventoryView) {
  const photoKeys = (await db.photo.findMany({ where: { inventoryId: inv.id, phase: "ENTREE" }, select: { r2Key: true }, orderBy: { r2Key: "asc" } })).map((p) => p.r2Key);
  return { structure: inv.s, values: inv.v, photoKeys };
}
