// Biens et chambres : toutes les lectures et écritures passent par un filtre de compte.
import type { Prisma, Property, Unit } from "@prisma/client";
import { accountIdsOf, type Actor } from "./access";
import { db } from "./db";
import { HttpError } from "./http";
import { DESCRIPTION_KEYS, OWNER_KEYS, inventoryStructureFor, type DescriptionKey, type PropertyOwner } from "./property";

const MAX_VALUE = 500;

/** Bien d'un compte dont l'acteur est membre, sinon 404. Réservé au bailleur. */
export async function getProperty(actor: Actor, id: string): Promise<Property & { units: Unit[] }> {
  if (actor.role !== "OWNER") throw new HttpError(403, "Accès refusé");
  const p = await db.property.findFirst({
    where: { id, accountId: { in: await accountIdsOf(actor.id) } },
    include: { units: { orderBy: [{ position: "asc" }, { id: "asc" }] } },
  });
  if (!p) throw new HttpError(404, "Bien introuvable");
  return p;
}

function text(v: unknown, what: string, max = MAX_VALUE): string {
  if (typeof v !== "string") throw new HttpError(422, `${what} : texte attendu`);
  if (v.length > max) throw new HttpError(422, `${what} : ${max} caractères au plus`);
  return v;
}

function label(v: unknown, what: string): string {
  const s = text(v, what, 120).trim();
  if (!s) throw new HttpError(422, `${what} : champ obligatoire`);
  return s;
}

function strings<K extends string>(v: unknown, keys: readonly K[], what: string): Partial<Record<K, string>> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new HttpError(422, `${what} : objet attendu`);
  const out: Partial<Record<K, string>> = {};
  for (const [k, val] of Object.entries(v)) {
    if (!(keys as readonly string[]).includes(k)) throw new HttpError(422, `${what} : champ inconnu « ${k} »`);
    out[k as K] = text(val, `${what}.${k}`);
  }
  return out;
}

const MODES = ["ENTIER", "CHAMBRES"] as const;
const TYPES = ["MEUBLE", "VIDE"] as const;

export type NewProperty = { label: unknown; address: unknown; rentalMode: unknown; defaultLeaseType: unknown };

/** Crée un bien dans le premier compte de l'acteur. */
export async function createProperty(actor: Actor, input: NewProperty): Promise<{ id: string }> {
  if (actor.role !== "OWNER") throw new HttpError(403, "Accès refusé");
  if (typeof input !== "object" || input === null) throw new HttpError(422, "Requête invalide");
  const name = label(input.label, "Nom du bien");
  const address = text(input.address ?? "", "Adresse").trim();
  if (!MODES.includes(input.rentalMode as (typeof MODES)[number])) throw new HttpError(422, "Mode de location invalide");
  const type = input.defaultLeaseType ?? "MEUBLE";
  if (!TYPES.includes(type as (typeof TYPES)[number])) throw new HttpError(422, "Type de bail invalide");
  const [accountId] = await accountIdsOf(actor.id);
  if (!accountId) throw new HttpError(404, "Aucun compte");
  const p = await db.property.create({
    data: {
      accountId,
      label: name,
      address,
      rentalMode: input.rentalMode as (typeof MODES)[number],
      defaultLeaseType: type as (typeof TYPES)[number],
      description: { address },
    },
  });
  return { id: p.id };
}

export type PropertyChanges = { label?: unknown; address?: unknown; rentalMode?: unknown; owner?: unknown; description?: unknown };

export async function updateProperty(actor: Actor, id: string, ch: PropertyChanges): Promise<void> {
  const p = await getProperty(actor, id);
  if (typeof ch !== "object" || ch === null) throw new HttpError(422, "Requête invalide");
  const data: Prisma.PropertyUpdateInput = {};
  if (ch.label !== undefined) data.label = label(ch.label, "Nom du bien");
  if (ch.address !== undefined) data.address = text(ch.address, "Adresse").trim();
  if (ch.owner !== undefined) {
    const o = strings<keyof PropertyOwner>(ch.owner, OWNER_KEYS, "Bailleur");
    data.owner = { ...(p.owner as object), ...o };
  }
  if (ch.description !== undefined) {
    const d = strings<DescriptionKey>(ch.description, DESCRIPTION_KEYS, "Logement");
    data.description = { ...(p.description as object), ...d };
  }
  if (ch.rentalMode !== undefined && ch.rentalMode !== p.rentalMode) {
    if (!MODES.includes(ch.rentalMode as (typeof MODES)[number])) throw new HttpError(422, "Mode de location invalide");
    if (await db.lease.count({ where: { propertyId: p.id } })) throw new HttpError(409, "Le bien a déjà des baux");
    data.rentalMode = ch.rentalMode as (typeof MODES)[number];
  }
  await db.property.update({ where: { id: p.id }, data });
}

export async function propertyView(actor: Actor, id: string) {
  const p = await getProperty(actor, id);
  const leases = await db.lease.findMany({ where: { propertyId: p.id }, orderBy: { id: "asc" } });
  return {
    id: p.id,
    label: p.label,
    address: p.address,
    rentalMode: p.rentalMode,
    defaultLeaseType: p.defaultLeaseType,
    owner: p.owner,
    description: p.description,
    inventoryTemplate: p.inventoryTemplate,
    units: p.units.map((u) => ({ id: u.id, label: u.label, description: u.description, rooms: u.rooms })),
    leases: leases.map((l) => ({
      id: l.id,
      unitId: l.unitId,
      status: l.lockedAt ? "SIGNE" : "BROUILLON",
      tenantNames: String((l.conditions as { tenantName?: unknown } | null)?.tenantName ?? ""),
    })),
  };
}

export async function addUnit(actor: Actor, propertyId: string, name: unknown): Promise<{ id: string }> {
  const p = await getProperty(actor, propertyId);
  if (p.rentalMode !== "CHAMBRES") throw new HttpError(409, "Ce bien est loué en entier : pas de chambres");
  const l = label(name, "Nom de la chambre");
  const position = Math.max(-1, ...p.units.map((u) => u.position)) + 1;
  const u = await db.unit.create({ data: { propertyId: p.id, label: l, position } });
  return { id: u.id };
}

async function unitOf(actor: Actor, propertyId: string, unitId: unknown): Promise<Unit> {
  const p = await getProperty(actor, propertyId);
  const u = typeof unitId === "string" ? p.units.find((x) => x.id === unitId) : undefined;
  if (!u) throw new HttpError(404, "Chambre introuvable");
  return u;
}

export async function updateUnit(actor: Actor, propertyId: string, ch: { id?: unknown; label?: unknown; description?: unknown }) {
  const u = await unitOf(actor, propertyId, ch.id);
  const data: Prisma.UnitUpdateInput = {};
  if (ch.label !== undefined) data.label = label(ch.label, "Nom de la chambre");
  if (ch.description !== undefined) data.description = text(ch.description, "Description");
  await db.unit.update({ where: { id: u.id }, data });
}

export async function removeUnit(actor: Actor, propertyId: string, unitId: unknown) {
  const u = await unitOf(actor, propertyId, unitId);
  if (await db.lease.count({ where: { unitId: u.id } })) throw new HttpError(409, "La chambre a déjà un bail");
  await db.unit.delete({ where: { id: u.id } });
}

/** Champs de conditions vides d'un nouveau bail (à remplir par le bailleur). */
const EMPTY_TERMS = ["tenantName", "rent", "rentWords", "charges", "total", "deposit", "depositWords", "irlQuarter", "irlValue", "irlPublished"] as const;

/**
 * Crée un bail sur un bien : conditions et identité du bailleur reprises du bien, état des lieux d'entrée
 * selon le modèle du bien (et les pièces de la chambre en mode CHAMBRES).
 */
export async function createLease(actor: Actor, propertyId: string, unitId: unknown): Promise<{ id: string }> {
  const p = await getProperty(actor, propertyId);
  let unit: Unit | null = null;
  if (p.rentalMode === "CHAMBRES") {
    unit = typeof unitId === "string" ? (p.units.find((u) => u.id === unitId) ?? null) : null;
    if (!unit) throw new HttpError(422, "Choisissez une chambre de ce bien");
  } else if (unitId !== undefined && unitId !== null) throw new HttpError(422, "Ce bien se loue en entier : pas de chambre");
  if (unit && (await db.lease.count({ where: { unitId: unit.id, lockedAt: null } }))) throw new HttpError(409, "Cette chambre a déjà un bail en cours");
  const owner = (p.owner ?? {}) as Partial<PropertyOwner>;
  const description = (p.description ?? {}) as Partial<Record<DescriptionKey, string>>;
  const summary = description.dwellingSummary ?? "";
  const conditions = {
    ...Object.fromEntries(DESCRIPTION_KEYS.map((k) => [k, description[k] ?? ""])),
    ...(unit ? { dwellingSummary: summary ? `${unit.label} — ${summary}` : unit.label } : {}),
    ownerName: owner.ownerName ?? "",
    ownerBirth: owner.ownerBirth ?? "",
    ownerCity: owner.ownerCity ?? "",
    ...Object.fromEntries(EMPTY_TERMS.map((k) => [k, ""])),
    tenantAddressInPlace: description.address ?? "",
  };
  const ownerFields = {
    ownerStreet: owner.ownerStreet ?? "",
    ownerEmail: owner.ownerEmail ?? "",
    ownerPhone: owner.ownerPhone ?? "",
    iban: owner.iban ?? "",
  };
  const structure = inventoryStructureFor(p, unit);
  const lease = await db.$transaction(async (tx) => {
    const l = await tx.lease.create({ data: { propertyId: p.id, unitId: unit?.id ?? null, type: p.defaultLeaseType, conditions, ownerFields } });
    await tx.inventory.create({ data: { leaseId: l.id, structure, values: { "ident.type": "Entrée" } } });
    return l;
  });
  return { id: lease.id };
}
