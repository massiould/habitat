import type { InventoryStructure } from "./template";
import { FURNITURE_SECTION } from "./template";

export const photoSections = (s: InventoryStructure) => [...s.rooms.map((r) => r.key), FURNITURE_SECTION, "meters"];
