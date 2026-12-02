// Données propres à un bien : identité du bailleur, description du logement, modèle d'état des lieux.
import { STARTER_STRUCTURE, type InventoryStructure, type Room } from "./inventory/template";

export const OWNER_KEYS = ["ownerName", "ownerBirth", "ownerStreet", "ownerCity", "ownerEmail", "ownerPhone", "iban"] as const;

/** Clés « logement » de LeaseConditions, recopiées dans le bail à sa création. */
export const DESCRIPTION_KEYS = [
  "dwellingSummary",
  "address",
  "localisation",
  "housingType",
  "legalRegime",
  "constructionPeriod",
  "surface",
  "mainRooms",
  "otherParts",
  "hotWater",
  "privateAccessories",
  "commonParts",
  "itTech",
  "edlAddress",
  "edlLocalisation",
  "edlDescription",
  "parkingNumber",
] as const;

export type PropertyOwner = Record<(typeof OWNER_KEYS)[number], string>;
export type DescriptionKey = (typeof DESCRIPTION_KEYS)[number];

/**
 * Structure d'état des lieux d'un nouveau bail.
 * Bien en entier : le modèle du bien (ou STARTER_STRUCTURE).
 * Chambre : les pièces de la chambre d'abord, puis celles du modèle (parties communes).
 */
export function inventoryStructureFor(
  property: { inventoryTemplate: unknown },
  unit?: { rooms: unknown; label: string } | null,
): InventoryStructure {
  const base = (property.inventoryTemplate as InventoryStructure | null) ?? STARTER_STRUCTURE;
  if (!unit) return base;
  const own = Array.isArray(unit.rooms) ? (unit.rooms as Room[]) : [];
  return { ...base, rooms: [...own, ...base.rooms] };
}
