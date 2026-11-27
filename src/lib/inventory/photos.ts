import type { InventoryStructure } from "./template";
import { FURNITURE_SECTION } from "./template";

export const photoSections = (s: InventoryStructure) => [...s.rooms.map((r) => r.key), FURNITURE_SECTION, "meters"];

/** Compression côté téléphone ; pas de worker (il serait chargé depuis un CDN, impossible hors connexion). */
export const COMPRESS_OPTIONS = { maxWidthOrHeight: 1600, initialQuality: 0.7, fileType: "image/jpeg", useWebWorker: false } as const;
