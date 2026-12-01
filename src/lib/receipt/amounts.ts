// Montants et périodes des quittances (sans dépendance serveur : utilisable côté client).

/** « 650 », « 650,50 », « 1 200.00 € » → centimes ; null si illisible ou négatif. */
export function toCents(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) && v >= 0 ? Math.round(v * 100) : null;
  if (typeof v !== "string") return null;
  const t = v.replace(/[\s  €]/g, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

export const euros = (cents: number) =>
  new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(cents / 100).replace(/[  ]/g, " ");

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

export const isPeriod = (p: unknown): p is string => typeof p === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(p);

/** « 2026-12 » → « décembre 2026 » */
export function periodLabel(p: string): string {
  const [y, m] = p.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

export function daysInMonth(p: string): number {
  const [y, m] = p.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Jours couverts : le mois complet par défaut, sinon du 1er au dernier jour indiqués. */
export type Span = { firstDay?: number | null; lastDay?: number | null };
export function span(p: string, s: Span = {}): { first: number; last: number; days: number; total: number; partial: boolean } {
  const total = daysInMonth(p);
  const first = s.firstDay ?? 1;
  const last = s.lastDay ?? total;
  return { first, last, days: last - first + 1, total, partial: first !== 1 || last !== total };
}

/** Montant au prorata des jours occupés, arrondi au centime. */
export const prorata = (monthlyCents: number, days: number, total: number) => Math.round((monthlyCents * days) / total);

/** Premier et dernier jour couverts, au format JJ/MM/AAAA. */
export function periodBounds(p: string, s?: Span): { from: string; to: string } {
  const [y, m] = p.split("-").map(Number);
  const { first, last } = span(p, s);
  const mm = String(m).padStart(2, "0");
  const dd = (d: number) => String(d).padStart(2, "0");
  return { from: `${dd(first)}/${mm}/${y}`, to: `${dd(last)}/${mm}/${y}` };
}

/** « du 1er novembre 2026 au 30 novembre 2026 » */
export function periodLongBounds(p: string, s?: Span): string {
  const [y, m] = p.split("-").map(Number);
  const { first, last } = span(p, s);
  const day = (d: number) => (d === 1 ? "1er" : String(d));
  return `du ${day(first)} ${MONTHS[m - 1]} ${y} au ${day(last)} ${MONTHS[m - 1]} ${y}`;
}

/** « novembre 2026 » ou « novembre 2026 (du 15 au 30) » */
export function receiptLabel(p: string, s?: Span): string {
  const { first, last, partial } = span(p, s);
  return partial ? `${periodLabel(p)} (du ${first === 1 ? "1er" : first} au ${last})` : periodLabel(p);
}

/** « FR76 3000 … 1234 » → « FR76…1234 » */
export const maskIban = (iban?: string) => {
  const t = (iban ?? "").replace(/\s/g, "");
  return t.length > 8 ? `${t.slice(0, 4)}…${t.slice(-4)}` : "";
};
