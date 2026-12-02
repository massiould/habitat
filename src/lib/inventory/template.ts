// Structure de l'état des lieux contradictoire et de l'inventaire du mobilier.
import { HttpError } from "../http";

export type Grade = "N" | "B" | "U" | "M";
export const GRADES: { code: Grade; label: string; hint: string }[] = [
  { code: "N", label: "Neuf", hint: "Aucune trace d'usage" },
  { code: "B", label: "Bon état", hint: "Propre, sans défaut notable" },
  { code: "U", label: "État d'usage", hint: "Usure normale liée au temps" },
  { code: "M", label: "Mauvais état", hint: "Dégradé, à réparer ou remplacer" },
];

export type Room = { key: string; title: string; elements: string[] };
export type FurnitureLine = { key: string; room: string; label: string; mandatory: boolean };

export type InventoryStructure = {
  meters: string[];
  keys: string[];
  rooms: Room[];
  furniture: FurnitureLine[];
};

export const INVENTORY_STRUCTURE: InventoryStructure = {
  meters: [
    "Électricité — heures pleines",
    "Électricité — heures creuses",
    "Eau froide",
    "Eau chaude",
    "Gaz (le cas échéant)",
  ],
  keys: [
    "Clés de la porte d'entrée",
    "Badges / clés hall et portail",
    "Télécommande parking",
    "Clé de boîte aux lettres",
    "Autres",
  ],
  rooms: [
    {
      key: "entree",
      title: "Entrée",
      elements: ["Porte d'entrée et serrure", "Sol", "Murs", "Plafond", "Prises et interrupteurs", "Éclairage", "Placard", "Interphone / sonnette", "Tableau électrique"],
    },
    {
      key: "sejour",
      title: "Séjour avec cuisine ouverte",
      elements: [
        "Porte", "Sol", "Murs", "Plafond", "Fenêtres et vitrages", "Volets / stores", "Prises et interrupteurs", "Éclairage",
        "Radiateur / chauffage", "Prise TV / internet", "Plan de travail", "Évier et robinetterie", "Meubles de cuisine hauts et bas", "Hotte", "Crédence",
      ],
    },
    {
      key: "chambre1",
      title: "Chambre 1",
      elements: ["Porte", "Sol", "Murs", "Plafond", "Fenêtres et vitrages", "Volets / stores", "Prises et interrupteurs", "Éclairage", "Radiateur / chauffage", "Placard / penderie"],
    },
    {
      key: "chambre2",
      title: "Chambre 2 — chambre d'appoint de 7 m² (ancienne cuisine)",
      elements: ["Porte", "Sol", "Murs", "Plafond", "Fenêtre et vitrage", "Volet / store", "Prises et interrupteurs", "Éclairage", "Radiateur / chauffage"],
    },
    {
      key: "sdb",
      title: "Salle de bain",
      elements: ["Porte", "Sol", "Murs et faïence", "Plafond", "Baignoire / douche", "Lavabo et robinetterie", "Miroir / meuble", "Ventilation (VMC)", "Chauffe-eau", "Prises et interrupteurs", "Éclairage", "Sèche-serviettes"],
    },
    {
      key: "wc",
      title: "WC",
      elements: ["Porte", "Sol", "Murs", "Plafond", "Cuvette, abattant et chasse d'eau", "Ventilation", "Éclairage"],
    },
    { key: "balcon", title: "Balcon", elements: ["Sol", "Garde-corps", "Éclairage extérieur"] },
    { key: "parking", title: "Parking n° {parking}", elements: ["Emplacement", "Marquage au sol"] },
  ],
  furniture: [
    { key: "lit160", room: "Chambre 1", label: "Lit 160 × 190 avec matelas", mandatory: false },
    { key: "c1rideaux", room: "Chambre 1", label: "Rideaux ou volets occultants", mandatory: true },
    { key: "c1armoire", room: "Chambre 1", label: "Armoire / penderie", mandatory: false },
    { key: "c1chevet", room: "Chambre 1", label: "Table de chevet", mandatory: false },
    { key: "c1lum", room: "Chambre 1", label: "Luminaire", mandatory: true },
    { key: "lit90", room: "Chambre 2", label: "Lit 90 × 200 avec matelas", mandatory: false },
    { key: "c2couette", room: "Chambre 2", label: "Couette ou couverture", mandatory: true },
    { key: "c2rideaux", room: "Chambre 2", label: "Rideaux ou volet occultant", mandatory: true },
    { key: "c2rangement", room: "Chambre 2", label: "Rangement", mandatory: false },
    { key: "c2lum", room: "Chambre 2", label: "Luminaire", mandatory: true },
    { key: "salon", room: "Séjour", label: "Meuble de salon", mandatory: false },
    { key: "canape", room: "Séjour", label: "Canapé", mandatory: false },
    { key: "table", room: "Séjour", label: "Table", mandatory: true },
    { key: "chaises", room: "Séjour", label: "Chaises", mandatory: true },
    { key: "etageres", room: "Séjour", label: "Étagères de rangement", mandatory: true },
    { key: "meubletv", room: "Séjour", label: "Meuble TV", mandatory: false },
    { key: "sejlum", room: "Séjour", label: "Luminaire", mandatory: true },
    { key: "frigo", room: "Cuisine", label: "Réfrigérateur avec compartiment congélation", mandatory: true },
    { key: "four", room: "Cuisine", label: "Four", mandatory: true },
    { key: "plaques", room: "Cuisine", label: "Plaques de cuisson", mandatory: true },
    { key: "lavelinge", room: "Cuisine", label: "Lave-linge", mandatory: false },
    { key: "bouilloire", room: "Cuisine", label: "Bouilloire / cafetière", mandatory: false },
    { key: "assplates", room: "Cuisine", label: "Assiettes plates", mandatory: true },
    { key: "asscreuses", room: "Cuisine", label: "Assiettes creuses", mandatory: true },
    { key: "assdessert", room: "Cuisine", label: "Assiettes à dessert", mandatory: true },
    { key: "verres", room: "Cuisine", label: "Verres", mandatory: true },
    { key: "tasses", room: "Cuisine", label: "Tasses / bols", mandatory: true },
    { key: "couverts", room: "Cuisine", label: "Couverts (fourchettes, couteaux, cuillères)", mandatory: true },
    { key: "casseroles", room: "Cuisine", label: "Casseroles", mandatory: true },
    { key: "poele", room: "Cuisine", label: "Poêle", mandatory: true },
    { key: "ustensiles", room: "Cuisine", label: "Ustensiles (louche, spatule, ouvre-boîte)", mandatory: true },
    { key: "planche", room: "Cuisine", label: "Planche à découper, saladier", mandatory: false },
    { key: "aspirateur", room: "Entretien", label: "Aspirateur ou balai", mandatory: true },
    { key: "seau", room: "Entretien", label: "Seau et serpillère", mandatory: true },
    { key: "etendoir", room: "Entretien", label: "Étendoir à linge", mandatory: false },
    { key: "fer", room: "Entretien", label: "Fer et table à repasser", mandatory: false },
  ],
};

const ref = (key: string) => INVENTORY_STRUCTURE.rooms.find((r) => r.key === key)!.elements;
const sejourRef = ref("sejour");
const kitchenFrom = sejourRef.indexOf("Plan de travail");

/**
 * Modèle de départ d'un nouveau bien : générique, sans parking ni élément propre au bien historique.
 * Mobilier : la liste obligatoire du décret n° 2015-981 (lignes `mandatory` de INVENTORY_STRUCTURE).
 */
export const STARTER_STRUCTURE: InventoryStructure = {
  meters: [...INVENTORY_STRUCTURE.meters],
  keys: INVENTORY_STRUCTURE.keys.filter((k) => k !== "Télécommande parking"),
  rooms: [
    { key: "entree", title: "Entrée", elements: [...ref("entree")] },
    { key: "sejour", title: "Séjour", elements: sejourRef.slice(0, kitchenFrom) },
    {
      key: "cuisine",
      title: "Cuisine",
      elements: ["Porte", "Sol", "Murs", "Plafond", "Fenêtres et vitrages", "Prises et interrupteurs", "Éclairage", ...sejourRef.slice(kitchenFrom)],
    },
    { key: "chambre1", title: "Chambre", elements: [...ref("chambre1")] },
    { key: "sdb", title: "Salle de bain", elements: [...ref("sdb")] },
    { key: "wc", title: "WC", elements: [...ref("wc")] },
  ],
  furniture: [
    { key: "chcouette", room: "Chambre", label: "Couette ou couverture", mandatory: true },
    { key: "chrideaux", room: "Chambre", label: "Rideaux ou volets occultants", mandatory: true },
    { key: "chlum", room: "Chambre", label: "Luminaire", mandatory: true },
    ...INVENTORY_STRUCTURE.furniture.filter((f) => f.mandatory && !/^Chambre/.test(f.room)).map((f) => ({ ...f })),
  ],
};

export type Prefill = { nature?: string; entree?: Grade; obs?: string; qty?: string };

const plan = INVENTORY_STRUCTURE.rooms[1].elements.indexOf("Plan de travail");

export const INVENTORY_PREFILL: Record<string, Prefill> = {
  [`room.sejour.${plan}`]: { entree: "N", obs: "Neuf" },
  "furn.lit160": { qty: "1", entree: "B", obs: "Très bon état" },
  "furn.lit90": { qty: "1", entree: "B", obs: "Bon état" },
  "furn.salon": { qty: "1", entree: "U", obs: "Quelques détériorations — voir photos" },
  "furn.frigo": { qty: "1", entree: "N", obs: "Neuf" },
  "furn.four": { qty: "1", entree: "N", obs: "Neuf" },
  "furn.plaques": { qty: "1", entree: "N", obs: "Neuves" },
};

/** Valeurs initiales à plat : "<clé>.<champ>" -> valeur */
export function initialValues(): Record<string, string> {
  const out: Record<string, string> = { "ident.type": "Entrée" };
  for (const [k, p] of Object.entries(INVENTORY_PREFILL))
    for (const [field, val] of Object.entries(p)) if (val) out[`${k}.${field}`] = val;
  return out;
}

export function roomTitle(room: Room, parking: string): string {
  return room.title.replace("{parking}", parking);
}

/** Bloc photo « Mobilier et équipements » */
export const FURNITURE_SECTION = "furniture";

// ---------- validation d'une structure saisie par le bailleur ----------

const KEY_RE = /^[a-z0-9-]{1,30}$/;
const MAX_TEXT = 120;

function bad(message: string): never {
  throw new HttpError(422, message);
}

function title(v: unknown, what: string): string {
  if (typeof v !== "string") bad(`${what} : texte attendu`);
  const s = v.trim();
  if (!s) bad(`${what} : champ obligatoire`);
  if (s.length > MAX_TEXT) bad(`${what} : ${MAX_TEXT} caractères au plus`);
  return s;
}

function key(v: unknown, what: string, seen: Set<string>): string {
  if (typeof v !== "string" || !KEY_RE.test(v)) bad(`${what} : clé invalide (minuscules, chiffres et tirets, 30 caractères au plus)`);
  if (seen.has(v)) bad(`${what} : clé en double « ${v} »`);
  seen.add(v);
  return v;
}

function list(v: unknown, what: string, min: number, max: number): unknown[] {
  if (!Array.isArray(v)) bad(`${what} : liste attendue`);
  if (v.length < min) bad(`${what} : au moins ${min} requis`);
  if (v.length > max) bad(`${what} : ${max} au plus`);
  return v;
}

function obj(v: unknown, what: string): Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) bad(`${what} : objet attendu`);
  return v as Record<string, unknown>;
}

/** Pièces : 1 à 30, chacune avec 1 à 40 éléments, clés uniques. Renvoie 422 sinon. */
export function checkRooms(rooms: unknown): Room[] {
  const seen = new Set<string>();
  return list(rooms, "Pièces", 1, 30).map((r, i) => {
    const o = obj(r, `Pièce ${i + 1}`);
    const t = title(o.title, `Pièce ${i + 1} : titre`);
    return {
      key: key(o.key, `Pièce « ${t} »`, seen),
      title: t,
      elements: list(o.elements, `Pièce « ${t} » : éléments`, 1, 40).map((e) => title(e, `Pièce « ${t} » : élément`)),
    };
  });
}

/** Structure d'état des lieux saisie par le bailleur : renvoie la structure nettoyée, ou 422. */
export function checkStructure(s: unknown): InventoryStructure {
  const o = obj(s, "Structure");
  const furnitureKeys = new Set<string>();
  return {
    meters: list(o.meters, "Compteurs", 0, 20).map((m) => title(m, "Compteur")),
    keys: list(o.keys, "Clés", 0, 20).map((k) => title(k, "Clé remise")),
    rooms: checkRooms(o.rooms),
    furniture: list(o.furniture, "Mobilier", 0, 120).map((f, i) => {
      const l = obj(f, `Mobilier ${i + 1}`);
      return {
        key: key(l.key, `Mobilier ${i + 1}`, furnitureKeys),
        room: title(l.room, `Mobilier ${i + 1} : pièce`),
        label: title(l.label, `Mobilier ${i + 1} : libellé`),
        mandatory: l.mandatory === true,
      };
    }),
  };
}

/** Clé « slug » d'un titre, unique parmi `taken` (suffixe -2, -3…) ; `taken` est complété. */
export function slugKey(text: string, taken: Set<string>): string {
  const base = text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24).replace(/-+$/, "") || "piece";
  let k = base;
  for (let n = 2; taken.has(k); n++) k = `${base}-${n}`;
  taken.add(k);
  return k;
}
