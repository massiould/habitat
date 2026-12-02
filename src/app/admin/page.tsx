"use client";
import { useCallback, useEffect, useState } from "react";
import AppShell, { StatTile } from "@/components/AppShell";
import SignaturePad from "@/components/SignaturePad";
import ReceiptsPanel from "@/components/ReceiptsPanel";
import LeaseChooser from "@/components/LeaseChooser";
import { useLeaseId, withBail, withLease } from "@/components/useLeaseId";

type LeaseData = {
  locked: boolean;
  hasPdf: boolean;
  conditions: Record<string, string>;
  missing: { OWNER: string[]; TENANT: string[] };
  fieldDefs: { key: string; filledBy: "OWNER" | "TENANT"; required: boolean }[];
  myInitials: boolean;
  tenantAccount: { username: string; email: string | null; emailVerified: boolean; ownPassword: boolean } | null;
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
  const leaseId = useLeaseId();
  const [lease, setLease] = useState<LeaseData | null>(null);
  const [multi, setMulti] = useState(false);
  const [inv, setInv] = useState<InvSummary>(null);
  const [access, setAccess] = useState<{ username: string; password: string } | null>(null);
  const [showConditions, setShowConditions] = useState(false);

  const load = useCallback(async () => {
    const r = await fetch(withLease("/api/lease", leaseId), { cache: "no-store" });
    if (r.status === 401) return (window.location.href = "/login");
    if (r.status === 409) return setMulti(true);
    setLease(await r.json());
    const i = await fetch(withLease("/api/inventory/summary", leaseId), { cache: "no-store" });
    if (i.ok) setInv(await i.json());
  }, [leaseId]);

  useEffect(() => {
    load();
  }, [load]);

  async function createAccess() {
    if (!confirm("Créer un nouvel accès locataire ? L'ancien mot de passe ne fonctionnera plus.")) return;
    const r = await fetch(withLease("/api/tenant-access", leaseId), { method: "POST" });
    if (r.ok) setAccess(await r.json());
  }

  async function saveCondition(k: string, v: string) {
    if (!lease || lease.conditions[k] === v) return;
    await fetch(withLease("/api/lease/conditions", leaseId), { method: "PATCH", body: JSON.stringify({ [k]: v }) });
    await load();
  }

  if (multi) return <LeaseChooser />;
  if (!lease) return <Loading />;
  const signed = (r: string) => lease.signatures.some((s) => s.role === r);
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const ownerDone = lease.missing.OWNER.length === 0;
  const tenantDone = lease.missing.TENANT.length === 0;
  const req = (r: "OWNER" | "TENANT") => lease.fieldDefs.filter((f) => f.filledBy === r && f.required).length;
  const sigCount = lease.signatures.length;

  return (
    <AppShell title="Tableau de bord" active="admin" role="OWNER">
      {lease.conditions.dwellingSummary && <p className="-mt-1 text-sm muted">{lease.conditions.dwellingSummary}</p>}

      {!lease.myInitials && <InitialsCard onSaved={load} />}

      <section className="card flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="card-title">Contrat de location</h2>
          {lease.locked ? <span className="badge badge-ok">Signé</span> : <span className="badge badge-wait">En cours</span>}
        </div>
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          <StatTile label="Vous" value={`${req("OWNER") - lease.missing.OWNER.length}/${req("OWNER")}`} tone={ownerDone ? "ok" : "warn"} />
          <StatTile label="Locataire" value={`${req("TENANT") - lease.missing.TENANT.length}/${req("TENANT")}`} tone={tenantDone ? "ok" : "warn"} />
          <StatTile label="Signatures" value={`${sigCount}/2`} tone={sigCount === 2 ? "ok" : "info"} />
        </div>
        {!lease.locked && (!ownerDone || !tenantDone) && (
          <div className="flex flex-col gap-1 text-sm">
            {!ownerDone && <p><span className="font-medium">À compléter par vous :</span> <span className="muted">{lease.missing.OWNER.join(", ")}</span></p>}
            {!tenantDone && <p><span className="font-medium">À compléter par le locataire :</span> <span className="muted">{lease.missing.TENANT.join(", ")}</span></p>}
          </div>
        )}
        {lease.locked && <p className="notice notice-ok">Signé par les deux parties. Le PDF, avec ses annexes, est disponible.</p>}
        {!lease.locked && signed("OWNER") && signed("TENANT") && (
          <div className="notice notice-warn flex flex-wrap items-center justify-between gap-2">
            <span>La création du PDF a échoué.</span>
            <button className="link" onClick={async () => { const r = await fetch(withLease("/api/lease/finalize", leaseId), { method: "POST" }); const d = await r.json(); alert(r.ok ? (d.emailError ? "PDF créé, mais email non envoyé : " + d.emailError : "PDF créé et envoyé par email") : "Échec : " + d.error); load(); }}>
              Réessayer
            </button>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <a className="btn-primary" href={withBail("/bail", leaseId)}>{lease.locked ? "Voir le bail" : "Remplir et signer le bail"}</a>
          {lease.hasPdf && <a className="btn" href={withLease("/api/lease/download", leaseId)}>Télécharger le PDF</a>}
          {lease.hasPdf && <ResendButton url={withLease("/api/lease/email", leaseId)} />}
        </div>
      </section>

      <section className="card flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="card-title">État des lieux d&apos;entrée</h2>
          {inv && (inv.locked ? <span className="badge badge-ok">Signé</span> : inv.signatures.length ? <span className="badge badge-wait">En attente de signature</span> : <span className="badge badge-neutral">À faire</span>)}
        </div>
        {inv && (
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            <StatTile label="Photos" value={inv.photos} tone={inv.photos > 0 ? "info" : "neutral"} />
            <StatTile label="Signatures" value={`${inv.signatures.length}/2`} tone={inv.signatures.length === 2 ? "ok" : "neutral"} />
          </div>
        )}
        {inv && !inv.locked && inv.signatures.length === 1 && inv.signatures[0].role === "OWNER" && (
          <div className="notice notice-info flex flex-col gap-2">
            <span>En attente du locataire : il relit, signe et paraphe l&apos;état des lieux depuis son espace (menu « État des lieux »).</span>
            <RemindButton leaseId={leaseId} />
          </div>
        )}
        {inv && !inv.locked && inv.signatures.length === 2 && (
          <div className="notice notice-warn flex flex-wrap items-center justify-between gap-2">
            <span>La création du PDF a échoué.</span>
            <button className="link" onClick={async () => { const r = await fetch(withLease("/api/inventory/finalize", leaseId), { method: "POST" }); const d = await r.json(); alert(r.ok ? (d.emailError ? "PDF créé, mais email non envoyé : " + d.emailError : "PDF créé et envoyé par email") : "Échec : " + d.error); load(); }}>
              Réessayer
            </button>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <a className="btn-primary" href={withBail("/edl", leaseId)}>{inv?.locked ? "Voir l'état des lieux" : "Faire l'état des lieux"}</a>
          {inv?.hasPdf && <a className="btn" href={withLease("/api/inventory/download", leaseId)}>Télécharger le PDF</a>}
          {inv?.hasPdf && <ResendButton url={withLease("/api/inventory/email", leaseId)} />}
        </div>
      </section>

      {lease.locked && <ReceiptsPanel role="OWNER" />}

      <section className="card flex flex-col gap-3">
        <h2 className="card-title">Accès du locataire</h2>
        {access ? (
          <div className="notice notice-info flex flex-col gap-1.5">
            <p className="font-medium">À transmettre au locataire (affiché une seule fois)</p>
            <p>Lien : <b>{origin}/login</b></p>
            <p>Identifiant : <b>{access.username}</b></p>
            <p>Mot de passe : <b className="font-mono">{access.password}</b></p>
            <button
              className="btn mt-2 self-start"
              onClick={() => navigator.clipboard?.writeText(`Lien : ${origin}/login\nIdentifiant : ${access.username}\nMot de passe : ${access.password}`)}
            >
              Copier
            </button>
          </div>
        ) : (
          <>
            {lease.tenantAccount ? (
              <div className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
                <div><p className="muted">Identifiant provisoire</p><p className="font-medium">{lease.tenantAccount.username}</p></div>
                <div>
                  <p className="muted">Email</p>
                  <p className="font-medium">{lease.tenantAccount.emailVerified ? <>{lease.tenantAccount.email} <span className="badge badge-ok">Vérifié</span></> : <span className="badge badge-wait">Pas encore vérifié</span>}</p>
                </div>
                <div>
                  <p className="muted">Mot de passe</p>
                  <p className="font-medium">{lease.tenantAccount.ownPassword ? <span className="badge badge-ok">Personnel</span> : <span className="badge badge-wait">Provisoire</span>}</p>
                </div>
              </div>
            ) : (
              <p className="text-sm muted">Aucun accès locataire pour l&apos;instant.</p>
            )}
            <p className="text-sm muted">
              À sa première connexion avec le mot de passe provisoire, le locataire confirme son email par un code puis choisit son propre mot de passe.
              Créer un nouvel accès remplace l&apos;actuel : ses identifiants ne fonctionneront plus.
            </p>
            <button className="btn self-start" onClick={createAccess}>Créer un nouvel accès</button>
          </>
        )}
      </section>

      <section className="card flex flex-col gap-4">
        <button className="flex items-center justify-between text-left" onClick={() => setShowConditions((s) => !s)}>
          <span>
            <span className="card-title block">Conditions du bail</span>
            <span className="text-sm muted">Loyer, logement, indices (modification avancée)</span>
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
    </AppShell>
  );
}

function Loading() {
  return <main className="flex min-h-dvh items-center justify-center text-sm muted">Chargement…</main>;
}

function ResendButton({ url }: { url: string }) {
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  return (
    <button
      className="btn"
      disabled={state === "busy"}
      onClick={async () => {
        setState("busy");
        const r = await fetch(url, { method: "POST" });
        const d = await r.json().catch(() => ({}));
        setState(r.ok ? "done" : "idle");
        if (!r.ok) alert(d.error ?? "Échec de l'envoi");
      }}
    >
      {state === "busy" ? "Envoi…" : state === "done" ? "Email envoyé ✓" : "Renvoyer par email"}
    </button>
  );
}

function InitialsCard({ onSaved }: { onSaved: () => void }) {
  const [png, setPng] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  return (
    <section className="card flex flex-col gap-3" style={{ borderColor: "var(--warn)" }}>
      <div>
        <h2 className="card-title">Vos initiales</h2>
        <p className="text-sm muted">Elles figurent en bas de chaque page des documents signés. Les PDF en attente seront créés dès qu&apos;elles sont enregistrées.</p>
      </div>
      <SignaturePad size="initials" hint="Initiales" onChange={setPng} />
      {msg && <p className="notice notice-warn">{msg}</p>}
      <button
        className="btn-primary self-start"
        disabled={busy || !png}
        onClick={async () => {
          setBusy(true);
          setMsg("");
          const r = await fetch("/api/me/initials", { method: "POST", body: JSON.stringify({ initialsPng: png }) });
          const d = await r.json().catch(() => ({}));
          setBusy(false);
          if (!r.ok) return setMsg(d.error ?? "Erreur");
          if (d.inventory?.finalized || d.finalized) alert("Initiales enregistrées : le document signé a été créé et envoyé par email.");
          onSaved();
        }}
      >
        {busy ? "Enregistrement…" : "Enregistrer mes initiales"}
      </button>
    </section>
  );
}

function RemindButton({ leaseId }: { leaseId: string | null }) {
  const [state, setState] = useState<"idle" | "busy" | "sent">("idle");
  const [to, setTo] = useState("");
  return (
    <button
      className="btn self-start py-2 text-sm"
      disabled={state === "busy"}
      onClick={async () => {
        if (!confirm("Envoyer au locataire un email lui expliquant comment relire, signer et parapher l'état des lieux ?")) return;
        setState("busy");
        const r = await fetch(withLease("/api/inventory/remind", leaseId), { method: "POST" });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) {
          setState("idle");
          return alert(d.error ?? "Échec de l'envoi");
        }
        setTo(d.to);
        setState("sent");
      }}
    >
      {state === "busy" ? "Envoi…" : state === "sent" ? `Rappel envoyé à ${to} ✓` : "✉ Rappel au locataire par email"}
    </button>
  );
}
