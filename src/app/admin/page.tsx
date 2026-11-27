"use client";
import { useCallback, useEffect, useState } from "react";
import AppHeader from "@/components/AppHeader";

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

  if (!lease) return <Loading />;
  const signed = (r: string) => lease.signatures.some((s) => s.role === r);
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const ownerDone = lease.missing.OWNER.length === 0;
  const tenantDone = lease.missing.TENANT.length === 0;

  return (
    <>
      <AppHeader links={[{ href: "/bail", label: "Bail" }, { href: "/edl", label: "État des lieux" }]} />
      <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 pt-8 pb-24">
        <div>
          <p className="eyebrow">Tableau de bord</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">Votre location</h1>
          {lease.conditions.dwellingSummary && <p className="mt-1 text-sm muted">{lease.conditions.dwellingSummary}</p>}
        </div>

        <section className="card flex flex-col gap-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="card-title">Contrat de location</h2>
              <p className="text-sm muted">Bail meublé, signé électroniquement</p>
            </div>
            {lease.locked ? <span className="badge badge-ok">Signé</span> : <span className="badge badge-wait">En cours</span>}
          </div>

          {lease.locked ? (
            <p className="notice notice-ok">Signé par les deux parties. Le PDF, avec ses annexes, est disponible au téléchargement.</p>
          ) : (
            <ul className="flex flex-col divide-y text-sm" style={{ borderColor: "var(--line)" }}>
              <Row label="Vos informations" ok={ownerDone} detail={ownerDone ? "Complètes" : `À compléter : ${lease.missing.OWNER.join(", ")}`} />
              <Row label="Informations du locataire" ok={tenantDone} detail={tenantDone ? "Complètes" : `À compléter : ${lease.missing.TENANT.join(", ")}`} />
              <Row label="Signature du bailleur" ok={signed("OWNER")} detail={signed("OWNER") ? "Signé" : "En attente"} />
              <Row label="Signature du locataire" ok={signed("TENANT")} detail={signed("TENANT") ? "Signé" : "En attente"} />
            </ul>
          )}
          {!lease.locked && signed("OWNER") && signed("TENANT") && (
            <div className="notice notice-warn flex flex-wrap items-center justify-between gap-2">
              <span>La création du PDF a échoué.</span>
              <button className="link" onClick={async () => { const r = await fetch("/api/lease/finalize", { method: "POST" }); alert(r.ok ? "PDF du bail créé" : "Échec : " + (await r.json()).error); load(); }}>
                Réessayer
              </button>
            </div>
          )}
          <div className="flex flex-col gap-2 sm:flex-row">
            <a className="btn-primary flex-1" href="/bail">{lease.locked ? "Voir le bail" : "Remplir et signer le bail"}</a>
            {lease.hasPdf && <a className="btn flex-1" href="/api/lease/download">Télécharger le PDF</a>}
          </div>
        </section>

        <section className="card flex flex-col gap-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="card-title">État des lieux d&apos;entrée</h2>
              <p className="text-sm muted">Relevé pièce par pièce, photos et inventaire</p>
            </div>
            {inv && (inv.locked ? <span className="badge badge-ok">Signé</span> : <span className="badge badge-neutral">{inv.photos} photo{inv.photos > 1 ? "s" : ""} · {inv.signatures.length}/2 signatures</span>)}
          </div>
          {inv && !inv.locked && inv.signatures.length === 2 && (
            <div className="notice notice-warn flex flex-wrap items-center justify-between gap-2">
              <span>La création du PDF a échoué.</span>
              <button className="link" onClick={async () => { const r = await fetch("/api/inventory/finalize", { method: "POST" }); alert(r.ok ? "PDF de l'état des lieux créé" : "Échec : " + (await r.json()).error); load(); }}>
                Réessayer
              </button>
            </div>
          )}
          <div className="flex flex-col gap-2 sm:flex-row">
            <a className="btn-primary flex-1" href="/edl">{inv?.locked ? "Voir l'état des lieux" : "Faire l'état des lieux"}</a>
            {inv?.hasPdf && <a className="btn flex-1" href="/api/inventory/download">Télécharger le PDF</a>}
          </div>
        </section>

        <section className="card flex flex-col gap-4">
          <div>
            <h2 className="card-title">Accès du locataire</h2>
            <p className="text-sm muted">Identifiants personnels pour remplir et signer le bail.</p>
          </div>
          {access ? (
            <div className="notice notice-info flex flex-col gap-1.5">
              <p className="font-semibold">À transmettre au locataire (affiché une seule fois)</p>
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
            <>
              <p className="text-sm muted">Créer un nouvel accès remplace l&apos;accès existant : les anciens identifiants ne fonctionneront plus.</p>
              <button className="btn self-start" onClick={createAccess}>Créer un nouvel accès locataire</button>
            </>
          )}
        </section>

        <section className="card flex flex-col gap-4">
          <button className="flex items-center justify-between text-left" onClick={() => setShowConditions((s) => !s)}>
            <span>
              <span className="card-title block">Conditions du bail</span>
              <span className="text-sm muted">Loyer, logement, indices… (modification avancée)</span>
            </span>
            <span className="muted" aria-hidden>{showConditions ? "▾" : "▸"}</span>
          </button>
          {showConditions && (
            <div className="grid gap-4 sm:grid-cols-2">
              {Object.keys(LABELS).map((k) => (
                <label key={k} className="field">
                  <span>{LABELS[k]}</span>
                  <input defaultValue={lease.conditions[k] ?? ""} disabled={lease.locked} onBlur={(e) => saveCondition(k, e.target.value)} />
                </label>
              ))}
            </div>
          )}
        </section>
      </main>
    </>
  );
}

function Loading() {
  return <main className="flex min-h-dvh items-center justify-center text-sm muted">Chargement…</main>;
}

function Row({ label, ok, detail }: { label: string; ok: boolean; detail: string }) {
  return (
    <li className="flex items-start gap-3 py-3 first:pt-0 last:pb-0" style={{ borderColor: "var(--line)" }}>
      <span
        className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
        style={{ background: ok ? "var(--ok)" : "var(--line-strong)" }}
        aria-hidden
      >
        {ok ? "✓" : ""}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{label}</span>
        <span className={`block ${ok ? "" : "muted"}`} style={ok ? { color: "var(--ok)" } : {}}>{detail}</span>
      </span>
    </li>
  );
}
