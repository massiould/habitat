"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import AppShell, { StatTile } from "@/components/AppShell";
import SignaturePad from "@/components/SignaturePad";
import ReceiptsPanel from "@/components/ReceiptsPanel";
import LeaseChooser from "@/components/LeaseChooser";
import { LABELS } from "@/lib/lease/labels";
import { useLeaseId, withBail, withLease } from "@/components/useLeaseId";

type LeaseData = {
  locked: boolean;
  hasPdf: boolean;
  conditions: Record<string, string>;
  missing: { OWNER: string[]; TENANT: string[]; TENANTS: { name: string; fields: string[] }[] };
  fieldDefs: { key: string; filledBy: "OWNER" | "TENANT"; required: boolean }[];
  myInitials: boolean;
  solidarity: boolean;
  tenants: { userId: string | null; name: string }[];
  signatures: { role: "OWNER" | "TENANT"; signerName: string; signedAt: string }[];
};
type InvSummary = { locked: boolean; hasPdf: boolean; photos: number; tenants: number; signatures: { role: string }[] } | null;

export default function AdminPage() {
  const leaseId = useLeaseId();
  const [lease, setLease] = useState<LeaseData | null>(null);
  const [multi, setMulti] = useState(false);
  const [inv, setInv] = useState<InvSummary>(null);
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

  async function saveCondition(k: string, v: string) {
    if (!lease || lease.conditions[k] === v) return;
    const r = await fetch(withLease("/api/lease/conditions", leaseId), { method: "PATCH", body: JSON.stringify({ [k]: v }) });
    if (!r.ok) alert(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "Enregistrement impossible");
    await load();
  }

  if (multi) return <LeaseChooser />;
  if (!lease) return <Loading />;
  const ownerDone = lease.missing.OWNER.length === 0;
  // chaque locataire remplit ses propres champs
  const tenantsMissing = lease.missing.TENANTS.filter((t) => t.fields.length > 0);
  const tenantDone = lease.tenants.length > 0 && tenantsMissing.length === 0;
  const req = (r: "OWNER" | "TENANT") => lease.fieldDefs.filter((f) => f.filledBy === r && f.required).length;
  const tenantFilled = lease.missing.TENANTS.reduce((n, t) => n + req("TENANT") - t.fields.length, 0);
  const sigCount = lease.signatures.length;
  const parties = 1 + lease.tenants.length;
  const coloc = lease.tenants.length > 1;
  const invParties = 1 + (inv?.tenants ?? 1);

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
          <StatTile label={coloc ? "Locataires" : "Locataire"} value={`${tenantFilled}/${req("TENANT") * lease.tenants.length}`} tone={tenantDone ? "ok" : "warn"} />
          <StatTile label="Signatures" value={`${sigCount}/${parties}`} tone={sigCount === parties ? "ok" : "info"} />
        </div>
        {!lease.locked && (!ownerDone || !tenantDone) && (
          <div className="flex flex-col gap-1 text-sm">
            {!ownerDone && <p><span className="font-medium">À compléter par vous :</span> <span className="muted">{lease.missing.OWNER.join(", ")}</span></p>}
            {lease.tenants.length === 0 && <p className="muted">Invitez le locataire (carte « Locataires » ci-dessous).</p>}
            {tenantsMissing.map((t, i) => (
              <p key={i}>
                <span className="font-medium">À compléter par {coloc ? t.name : "le locataire"} :</span> <span className="muted">{t.fields.join(", ")}</span>
              </p>
            ))}
          </div>
        )}
        {coloc && (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={lease.solidarity}
              disabled={lease.locked}
              onChange={async (e) => {
                if (!confirm("Modifier la clause de solidarité efface les signatures déjà posées. Continuer ?")) return;
                await fetch(withLease("/api/lease/conditions", leaseId), { method: "PATCH", body: JSON.stringify({ solidarity: e.target.checked }) });
                await load();
              }}
            />
            <span>Colocataires tenus solidairement (loyer et charges)</span>
          </label>
        )}
        {lease.locked && <p className="notice notice-ok">Signé par {coloc ? "toutes les parties" : "les deux parties"}. Le PDF, avec ses annexes, est disponible.</p>}
        {!lease.locked && lease.tenants.length > 0 && sigCount === parties && (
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
            <StatTile label="Signatures" value={`${inv.signatures.length}/${invParties}`} tone={inv.signatures.length === invParties ? "ok" : "neutral"} />
          </div>
        )}
        {inv && !inv.locked && inv.signatures.some((s) => s.role === "OWNER") && inv.signatures.length < invParties && (
          <div className="notice notice-info flex flex-col gap-2">
            <span>En attente {invParties > 2 ? "des locataires qui n'ont pas signé : chacun relit" : "du locataire : il relit"}, signe et paraphe l&apos;état des lieux depuis son espace (menu « État des lieux »).</span>
            <RemindButton leaseId={leaseId} />
          </div>
        )}
        {inv && !inv.locked && inv.signatures.length === invParties && (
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

      <TenantsCard leaseId={leaseId} locked={lease.locked} onChange={load} />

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

type Tenant = { userId: string | null; name: string; email: string; emailVerified: boolean; ownPassword: boolean };
type Credentials = { name: string; username: string; password: string };

/** Locataires du bail : liste, état du compte et, avant signature, invitation, nouveau mot de passe, retrait. */
function TenantsCard({ leaseId, locked, onChange }: { leaseId: string | null; locked: boolean; onChange: () => void }) {
  const [tenants, setTenants] = useState<Tenant[] | null>(null);
  const [creds, setCreds] = useState<Credentials | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const origin = typeof window !== "undefined" ? window.location.origin : "";

  const load = useCallback(async () => {
    const r = await fetch(withLease("/api/lease/tenants", leaseId), { cache: "no-store" });
    if (r.ok) setTenants((await r.json()).tenants);
  }, [leaseId]);
  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  /** Appel d'API ; renvoie la réponse JSON si elle a réussi, sinon affiche l'erreur. */
  async function call(url: string, method: string, body: unknown) {
    setBusy(true);
    setNotice(null);
    try {
      const r = await fetch(withLease(url, leaseId), { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setNotice({ ok: false, text: d.error ?? "Opération impossible." });
        return null;
      }
      await load();
      onChange();
      return d;
    } catch {
      setNotice({ ok: false, text: "Opération impossible. Réessayez." });
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function invite(e: FormEvent) {
    e.preventDefault();
    const d = await call("/api/lease/tenants", "POST", { fullName: name, email });
    if (!d) return;
    const who = name.trim();
    setName("");
    setEmail("");
    if (d.existing) {
      setCreds(null);
      setNotice({ ok: true, text: `${who} a déjà un compte : il retrouve ce bail en se connectant avec ses identifiants habituels.` });
    } else setCreds({ name: who, username: d.username, password: d.password });
  }

  async function reset(t: Tenant) {
    if (!confirm(`Créer un nouveau mot de passe provisoire pour ${t.name} ? L'actuel ne fonctionnera plus.`)) return;
    const d = await call("/api/lease/tenants/reset", "POST", { userId: t.userId });
    if (d) setCreds({ name: t.name, username: d.username, password: d.password });
  }

  async function remove(t: Tenant) {
    if (!confirm(`Retirer ${t.name} de ce bail ? Les signatures déjà posées seront effacées.`)) return;
    if (await call("/api/lease/tenants", "DELETE", { userId: t.userId })) setCreds(null);
  }

  return (
    <section className="card flex flex-col gap-3">
      <h2 className="card-title">Locataires</h2>
      {notice && <p className={`notice ${notice.ok ? "notice-ok" : "notice-warn"}`} role="status">{notice.text}</p>}
      {creds && (
        <div className="notice notice-info flex flex-col gap-1.5">
          <p className="font-medium">À transmettre à {creds.name} (affiché une seule fois)</p>
          <p>Lien : <b>{origin}/login</b></p>
          <p>Identifiant : <b>{creds.username}</b></p>
          <p>Mot de passe : <b className="font-mono">{creds.password}</b></p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button className="btn" onClick={() => navigator.clipboard?.writeText(`Lien : ${origin}/login\nIdentifiant : ${creds.username}\nMot de passe : ${creds.password}`)}>
              Copier
            </button>
            <button className="btn" onClick={() => setCreds(null)}>Masquer</button>
          </div>
        </div>
      )}
      {tenants && tenants.length === 0 && <p className="text-sm muted">Aucun locataire pour l&apos;instant.</p>}
      <ul className="flex flex-col gap-3">
        {tenants?.map((t) => (
          <li key={t.userId ?? t.name} className="flex flex-col gap-2 rounded-md border p-3" style={{ borderColor: "var(--line)" }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 truncate font-medium">{t.name || "Locataire"}</span>
              <span className="flex flex-wrap gap-1.5">
                {t.emailVerified ? <span className="badge badge-ok">Email vérifié</span> : <span className="badge badge-wait">Email non vérifié</span>}
                {t.ownPassword ? <span className="badge badge-ok">Mot de passe choisi</span> : <span className="badge badge-wait">Mot de passe provisoire</span>}
              </span>
            </div>
            {t.email && <p className="text-sm muted break-all">{t.email}</p>}
            {!locked && t.userId && (
              <div className="flex flex-wrap gap-2">
                <button className="btn py-2 text-sm" disabled={busy} onClick={() => reset(t)}>Nouveau mot de passe</button>
                <button className="btn py-2 text-sm" disabled={busy} onClick={() => remove(t)}>Retirer</button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {!locked && (
        <form className="flex flex-col gap-3" onSubmit={invite}>
          <p className="text-sm muted">
            Inviter un locataire crée son accès ; s&apos;il a déjà un compte avec cette adresse vérifiée, ce bail y est simplement ajouté.
            À sa première connexion, il confirme son email par un code puis choisit son mot de passe.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="field">
              <span>Nom et prénom</span>
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Ex. Madame Camille EXEMPLE" />
            </label>
            <label className="field">
              <span>Email</span>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} autoComplete="off" />
            </label>
          </div>
          <button className="btn-primary self-start" disabled={busy || !name.trim() || !email.trim()}>Inviter</button>
        </form>
      )}
    </section>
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
