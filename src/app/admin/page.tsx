"use client";
import { useCallback, useEffect, useState } from "react";
import LogoutButton from "@/components/LogoutButton";

type LeaseData = {
  locked: boolean;
  hasPdf: boolean;
  conditions: Record<string, string>;
  missing: { OWNER: string[]; TENANT: string[] };
  signatures: { role: "OWNER" | "TENANT"; signerName: string; signedAt: string }[];
};
type InvSummary = { locked: boolean; hasPdf: boolean; photos: number; signatures: { role: string }[] } | null;

const LABELS: Record<string, string> = {
  ownerName: "Bailleur (civilité, prénom, NOM)",
  ownerBirth: "Bailleur — date et lieu de naissance",
  ownerCity: "Bailleur — ville / pays",
  tenantName: "Locataire (civilité, prénom, NOM)",
  dwellingSummary: "Logement (résumé)",
  address: "Adresse du logement",
  localisation: "Localisation",
  housingType: "Type d'habitat",
  legalRegime: "Régime juridique",
  constructionPeriod: "Période de construction",
  surface: "Surface habitable",
  mainRooms: "Pièces principales",
  otherParts: "Autres parties",
  hotWater: "Eau chaude sanitaire",
  privateAccessories: "Locaux accessoires privatifs",
  commonParts: "Parties communes",
  itTech: "Technologies de l'information",
  rent: "Loyer HC (€)",
  rentWords: "Loyer en lettres",
  charges: "Forfait de charges (€)",
  total: "Total mensuel (€)",
  deposit: "Dépôt de garantie (€)",
  depositWords: "Dépôt en lettres",
  irlQuarter: "IRL — trimestre",
  irlValue: "IRL — valeur",
  irlPublished: "IRL — date de publication",
  edlAddress: "État des lieux — adresse",
  edlLocalisation: "État des lieux — localisation",
  edlDescription: "État des lieux — description",
  tenantAddressInPlace: "Adresse du locataire dans les lieux",
  parkingNumber: "N° de parking",
};

export default function AdminPage() {
  const [lease, setLease] = useState<LeaseData | null>(null);
  const [inv, setInv] = useState<InvSummary>(null);
  const [access, setAccess] = useState<{ username: string; password: string } | null>(null);
  const [showConditions, setShowConditions] = useState(false);

  const load = useCallback(async () => {
    const r = await fetch("/api/lease", { cache: "no-store" });
    if (r.status === 401) return (window.location.href = "/login");
    setLease(await r.json());
    const i = await fetch("/api/inventory/summary", { cache: "no-store" });
    if (i.ok) setInv(await i.json());
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function createAccess() {
    if (!confirm("Créer un nouvel accès locataire ? L'ancien mot de passe ne fonctionnera plus.")) return;
    const r = await fetch("/api/tenant-access", { method: "POST" });
    if (r.ok) setAccess(await r.json());
  }

  async function saveCondition(k: string, v: string) {
    if (!lease || lease.conditions[k] === v) return;
    await fetch("/api/lease/conditions", { method: "PATCH", body: JSON.stringify({ [k]: v }) });
    await load();
  }

  if (!lease) return <main className="p-4">Chargement…</main>;
  const signed = (r: string) => lease.signatures.some((s) => s.role === r);
  const origin = typeof window !== "undefined" ? window.location.origin : "";

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-5 p-4 pb-24">
      <header className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Tableau de bord</h1>
        <LogoutButton />
      </header>

      <section className="card flex flex-col gap-3">
        <h2 className="font-semibold">Bail</h2>
        {lease.locked ? (
          <p>Signé par les deux parties ✓ {lease.hasPdf && <a className="underline" href="/api/lease/download">Télécharger le PDF</a>}</p>
        ) : (
          <ul className="flex flex-col gap-1 text-sm">
            <li>Vos champs : {lease.missing.OWNER.length ? `à compléter (${lease.missing.OWNER.join(", ")})` : "complets ✓"}</li>
            <li>Champs du locataire : {lease.missing.TENANT.length ? `à compléter (${lease.missing.TENANT.join(", ")})` : "complets ✓"}</li>
            <li>Signature bailleur : {signed("OWNER") ? "✓" : "—"} · Signature locataire : {signed("TENANT") ? "✓" : "—"}</li>
            {signed("OWNER") && signed("TENANT") && (
              <li>
                La création du PDF a échoué.{" "}
                <button className="underline" onClick={async () => { const r = await fetch("/api/lease/finalize", { method: "POST" }); alert(r.ok ? "PDF du bail créé" : "Échec : " + (await r.json()).error); load(); }}>
                  Réessayer
                </button>
              </li>
            )}
          </ul>
        )}
        <a className="btn-primary text-center" href="/bail">{lease.locked ? "Voir le bail" : "Remplir et signer le bail"}</a>
      </section>

      <section className="card flex flex-col gap-3">
        <h2 className="font-semibold">Accès du locataire</h2>
        {access ? (
          <div className="flex flex-col gap-1 rounded-lg bg-amber-50 p-3 text-sm">
            <p>À transmettre au locataire (affiché une seule fois) :</p>
            <p>Lien : <b>{origin}/login</b></p>
            <p>Identifiant : <b>{access.username}</b></p>
            <p>Mot de passe : <b className="font-mono">{access.password}</b></p>
            <button
              className="btn mt-2"
              onClick={() => navigator.clipboard?.writeText(`Lien : ${origin}/login\nIdentifiant : ${access.username}\nMot de passe : ${access.password}`)}
            >
              Copier
            </button>
          </div>
        ) : (
          <button className="btn" onClick={createAccess}>Créer l&apos;accès locataire</button>
        )}
      </section>

      <section className="card flex flex-col gap-3">
        <h2 className="font-semibold">État des lieux d&apos;entrée</h2>
        {inv && (
          <p className="text-sm">
            {inv.locked ? "Signé ✓" : `${inv.photos} photo(s) · signatures : ${inv.signatures.length}/2`}{" "}
            {inv.hasPdf && <a className="underline" href="/api/inventory/download">Télécharger le PDF</a>}
            {!inv.locked && inv.signatures.length === 2 && (
              <button className="underline" onClick={async () => { const r = await fetch("/api/inventory/finalize", { method: "POST" }); alert(r.ok ? "PDF de l'état des lieux créé" : "Échec : " + (await r.json()).error); load(); }}>
                La création du PDF a échoué — réessayer
              </button>
            )}
          </p>
        )}
        <a className="btn-primary text-center" href="/edl">{inv?.locked ? "Voir l'état des lieux" : "Faire l'état des lieux"}</a>
      </section>

      <section className="card flex flex-col gap-3">
        <button className="text-left font-semibold" onClick={() => setShowConditions((s) => !s)}>
          Conditions du bail {showConditions ? "▾" : "▸"}
        </button>
        {showConditions &&
          Object.keys(LABELS).map((k) => (
            <label key={k} className="field">
              <span>{LABELS[k]}</span>
              <input defaultValue={lease.conditions[k] ?? ""} disabled={lease.locked} onBlur={(e) => saveCondition(k, e.target.value)} />
            </label>
          ))}
      </section>
    </main>
  );
}
