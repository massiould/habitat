"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import LeasePreview from "@/components/LeasePreview";
import SignaturePad from "@/components/SignaturePad";
import AppShell from "@/components/AppShell";
import LeaseChooser from "@/components/LeaseChooser";
import { useLeaseId, withBail, withLease } from "@/components/useLeaseId";
import type { LeaseFieldDef, Section } from "@/lib/lease/template";
import { tenantSignature } from "@/lib/tenant-signature";

type Data = {
  role: "OWNER" | "TENANT";
  locked: boolean;
  hasPdf: boolean;
  inventoryHasPdf: boolean;
  inventoryAwaitingTenant: boolean;
  fieldDefs: LeaseFieldDef[];
  fields: Record<string, string>;
  names: { owner: string; tenant: string; me: string | null };
  missing: { OWNER: string[]; TENANT: string[]; TENANTS: { name: string; fields: string[] }[] };
  sections: Section[];
  me: string;
  tenants: { userId: string | null; name: string }[];
  signatures: { role: "OWNER" | "TENANT"; userId: string | null; signerName: string; signedAt: string }[];
  myInitials: boolean;
  initials: { OWNER: boolean; TENANT: boolean; TENANTS: boolean[] };
  myEmailVerified: boolean;
};

export default function BailPage() {
  const leaseId = useLeaseId();
  const [data, setData] = useState<Data | null>(null);
  const [multi, setMulti] = useState(false);
  const [saving, setSaving] = useState<Record<string, "saving" | "saved" | "error">>({});
  const [png, setPng] = useState<string | null>(null);
  const [initialsPng, setInitialsPng] = useState<string | null>(null);
  const [mention, setMention] = useState("");
  const [signerName, setSignerName] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await fetch(withLease("/api/lease", leaseId), { cache: "no-store" });
    if (r.status === 401) return (window.location.href = "/login");
    if (r.status === 403) return (window.location.href = "/bienvenue");
    if (r.status === 409) return setMulti(true);
    const d: Data = await r.json();
    setData(d);
    setSignerName((n) => n || (d.role === "OWNER" ? d.names.owner : (d.names.me ?? d.names.tenant)).replace(/^(Madame|Monsieur)\s+/, ""));
  }, [leaseId]);

  useEffect(() => {
    load();
  }, [load]);

  // enregistre aussi pendant la frappe / le remplissage automatique du navigateur (qui ne déclenche pas onBlur)
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  function saveSoon(key: string, value: string) {
    clearTimeout(timers.current[key]);
    timers.current[key] = setTimeout(() => save(key, value), 800);
  }

  async function save(key: string, value: string) {
    clearTimeout(timers.current[key]);
    if (!data || (data.fields[key] ?? "") === value) return;
    setSaving((s) => ({ ...s, [key]: "saving" }));
    const r = await fetch(withLease("/api/lease/fields", leaseId), { method: "PATCH", body: JSON.stringify({ key, value }) });
    setSaving((s) => ({ ...s, [key]: r.ok ? "saved" : "error" }));
    if (r.ok) await load();
  }

  async function sign() {
    setBusy(true);
    setMsg("");
    const r = await fetch(withLease("/api/lease/sign", leaseId), { method: "POST", body: JSON.stringify({ signerName, mention, imagePng: png, initialsPng }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setMsg(d.error ?? "Erreur");
    setMsg(d.pdfError ?? d.emailError ?? (d.waitingInitials ? `Signature enregistrée. Le PDF sera créé dès que ${data && data.tenants.length > 1 ? "chaque partie aura" : "l'autre partie aura"} ajouté ses initiales.` : "Signature enregistrée."));
    await load();
  }

  async function saveInitials() {
    setBusy(true);
    setMsg("");
    const r = await fetch("/api/me/initials", { method: "POST", body: JSON.stringify({ initialsPng }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setMsg(d.error ?? "Erreur");
    setMsg(d.pdfError ?? d.emailError ?? (d.finalized ? "Initiales enregistrées : le bail signé a été créé et envoyé par email." : "Initiales enregistrées."));
    await load();
  }

  if (multi) return <LeaseChooser />;
  if (!data) return <main className="flex min-h-dvh items-center justify-center text-sm muted">Chargement…</main>;
  const mine = data.fieldDefs.filter((f) => f.filledBy === data.role);
  const single = data.tenants.length <= 1;
  const ownerSig = data.signatures.find((s) => s.role === "OWNER");
  // chaque locataire a sa signature (bail repris : la signature existante compte)
  const tenantSigs = data.tenants.map((t) => tenantSignature(data.signatures, t.userId, single));
  const mySig = data.role === "OWNER" ? ownerSig : tenantSignature(data.signatures, data.me, single);
  const parties = 1 + data.tenants.length;
  const signedCount = (ownerSig ? 1 : 0) + tenantSigs.filter(Boolean).length;
  const othersSigned = signedCount === parties;
  const allMissing = [
    ...data.missing.OWNER,
    ...data.missing.TENANTS.flatMap((t) => (single ? t.fields : t.fields.map((f) => `${f} (${t.name})`))),
  ];
  const myMissing = data.missing[data.role];
  const everyone = single ? "les deux parties" : "toutes les parties";

  return (
    <AppShell title="Contrat de location" active="bail" role={data.role}>
        <div className="-mt-1 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm muted">Bail meublé · {data.names.owner} et {data.names.tenant}</p>
          {data.locked ? <span className="badge badge-ok">Signé par {everyone}</span> : <span className="badge badge-wait">En attente de signature</span>}
        </div>

        {data.role === "TENANT" && data.inventoryAwaitingTenant && (
          <a href={withBail("/etat-des-lieux", leaseId)} className="notice notice-info flex items-center justify-between gap-3">
            <span><b>État des lieux d&apos;entrée :</b> relisez-le et signez-le depuis votre espace.</span>
            <span className="font-medium">Relire et signer →</span>
          </a>
        )}

        {!data.locked && (
          <ol className="grid grid-cols-3 gap-2 text-[13px] sm:text-sm">
            <Step n={1} label="Informations" done={myMissing.length === 0} />
            <Step n={2} label="Relecture" done={myMissing.length === 0} />
            <Step n={3} label="Signature" done={!!mySig} />
          </ol>
        )}

        {data.locked && (
          <section className="card flex flex-col gap-4">
            <div className="notice notice-ok">
              <p className="font-semibold">Le bail est signé par {everyone}.</p>
              <p className="mt-0.5">Il a été envoyé par email à {everyone}. Vous pouvez aussi le télécharger ici : il contient ses annexes.</p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              {data.hasPdf && <a className="btn-primary flex-1" href={withLease("/api/lease/download", leaseId)}>Télécharger le bail signé (PDF)</a>}
              {data.inventoryHasPdf && <a className="btn flex-1" href={withLease("/api/inventory/download", leaseId)}>Télécharger l&apos;état des lieux d&apos;entrée</a>}
            </div>
          </section>
        )}

        {!data.locked && (
          <section className="card flex flex-col gap-5">
            <SectionTitle n={1} title="Vos informations" subtitle="Elles figureront dans le bail. Les champs marqués * sont obligatoires." done={myMissing.length === 0} />
            <div className="grid gap-4 sm:grid-cols-2">
              {mine.map((f) =>
                f.key === "tenantEmail" ? (
                  <div key={f.key} className="field">
                    <span>{f.label}</span>
                    <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-2.5" style={{ borderColor: "var(--line)", background: "#f7f8fa" }}>
                      <span className="truncate">{data.fields.tenantEmail || "—"}</span>
                      {data.myEmailVerified && <span className="badge badge-ok">Vérifié</span>}
                    </div>
                    <a className="link self-start text-xs" href="/bienvenue?email=1">Changer d&apos;email</a>
                  </div>
                ) : (
                <label key={f.key} className="field">
                  <span className="flex items-center justify-between gap-2">
                    <span>
                      {f.label} {f.required && <span style={{ color: "var(--danger)" }}>*</span>}
                    </span>
                    <SaveState state={saving[f.key]} />
                  </span>
                  {f.type === "choice" ? (
                    <select defaultValue={data.fields[f.key] ?? ""} onChange={(e) => save(f.key, e.target.value)}>
                      <option value="">— choisir —</option>
                      {f.options!.map((o) => <option key={o}>{o}</option>)}
                    </select>
                  ) : (
                    <input
                      type={f.type}
                      defaultValue={data.fields[f.key] ?? ""}
                      placeholder={f.placeholder}
                      onChange={(e) => saveSoon(f.key, e.target.value.trim())}
                      onBlur={(e) => save(f.key, e.target.value.trim())}
                    />
                  )}
                </label>
                ),
              )}
            </div>
            <p className="text-xs muted">
              Chaque champ est enregistré automatiquement. Modifier un champ après une signature annule les signatures déjà données.
            </p>
          </section>
        )}

        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            {data.locked ? (
              <h2 className="card-title">Le bail</h2>
            ) : (
              <SectionTitle n={2} title="Relisez le bail" subtitle="Texte complet, tel qu'il sera signé." />
            )}
            <a className="btn shrink-0 px-3 py-2 text-sm" href={withLease("/api/lease/pdf", leaseId)} target="_blank">Aperçu PDF</a>
          </div>
          <div className="paper">
            <LeasePreview sections={data.sections} />
          </div>
        </section>

        {!data.locked && (
          <section className="card flex flex-col gap-5">
            <SectionTitle n={3} title="Signature" subtitle="Signature électronique, valant paraphe de chaque page et des annexes." done={!!mySig} />
            <p className="text-sm muted">Signatures : {signedCount} / {parties}</p>
            <div className="grid grid-cols-2 gap-2 text-sm">
              <SignerChip label="Bailleur" ok={!!ownerSig} />
              {single ? (
                <SignerChip label="Locataire" ok={!!tenantSigs[0]} />
              ) : (
                data.tenants.map((t, i) => <SignerChip key={t.userId ?? i} label={t.name} ok={!!tenantSigs[i]} />)
              )}
            </div>
            {allMissing.length > 0 ? (
              <div className="notice notice-warn">
                <p className="font-semibold">Avant de signer, il reste à compléter :</p>
                <p className="mt-0.5">{allMissing.join(", ")}.</p>
              </div>
            ) : mySig ? (
              <>
                <div className="notice notice-ok">
                  Vous avez signé le {new Date(mySig.signedAt).toLocaleString("fr-FR")}.{" "}
                  {!othersSigned
                    ? single
                      ? "En attente de la signature de l'autre partie."
                      : "En attente de la signature des autres parties."
                    : !data.initials.OWNER || !data.initials.TENANT
                      ? `Le PDF sera créé dès que ${!data.myInitials ? "vous aurez" : single ? "l'autre partie aura" : "chaque partie aura"} ajouté ses initiales.`
                      : ""}
                </div>
                {!data.myInitials && (
                  <div className="flex flex-col gap-3 rounded-md border p-4" style={{ borderColor: "var(--line)" }}>
                    <p className="font-medium">Ajoutez vos initiales</p>
                    <p className="text-sm muted">Elles figureront en bas de chaque page du bail et de ses annexes. Votre signature reste valable.</p>
                    <SignaturePad size="initials" hint="Initiales" onChange={setInitialsPng} />
                    <button className="btn-primary self-start" disabled={busy || !initialsPng} onClick={saveInitials}>
                      {busy ? "Enregistrement…" : "Enregistrer mes initiales"}
                    </button>
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="field">
                    <span>Votre nom et prénom</span>
                    <input value={signerName} onChange={(e) => setSignerName(e.target.value)} />
                  </label>
                  <label className="field">
                    <span>Recopiez « Lu et approuvé »</span>
                    <input value={mention} onChange={(e) => setMention(e.target.value)} placeholder="Lu et approuvé" />
                  </label>
                </div>
                <SignaturePad onChange={setPng} />
                {!data.myInitials && (
                  <div className="flex flex-col gap-2">
                    <p className="text-sm font-medium">Vos initiales <span className="font-normal muted">(en bas de chaque page)</span></p>
                    <SignaturePad size="initials" hint="Initiales" onChange={setInitialsPng} />
                  </div>
                )}
                <button className="btn-primary" disabled={busy || !png || !mention || !signerName || (!data.myInitials && !initialsPng)} onClick={sign}>
                  {busy ? "Signature en cours…" : "Signer le bail"}
                </button>
              </>
            )}
            {msg && <p className="notice notice-info">{msg}</p>}
          </section>
        )}
    </AppShell>
  );
}

function Step({ n, label, done }: { n: number; label: string; done: boolean }) {
  return (
    <li className="flex items-center gap-2 rounded-md border bg-white px-2.5 py-2" style={{ borderColor: "var(--line)" }}>
      <span className={`step-num h-6! w-6! text-xs! ${done ? "done" : ""}`}>{done ? "✓" : n}</span>
      <span className="truncate font-medium">{label}</span>
    </li>
  );
}

function SectionTitle({ n, title, subtitle, done }: { n: number; title: string; subtitle?: string; done?: boolean }) {
  return (
    <div className="flex items-start gap-3">
      <span className={`step-num ${done ? "done" : ""}`}>{done ? "✓" : n}</span>
      <div>
        <h2 className="card-title">{title}</h2>
        {subtitle && <p className="text-sm muted">{subtitle}</p>}
      </div>
    </div>
  );
}

function SaveState({ state }: { state?: "saving" | "saved" | "error" }) {
  if (state === "saving") return <span className="text-xs font-normal muted">Enregistrement…</span>;
  if (state === "saved") return <span className="text-xs font-semibold" style={{ color: "var(--ok)" }}>Enregistré ✓</span>;
  if (state === "error") return <span className="text-xs font-semibold" style={{ color: "var(--danger)" }}>Erreur</span>;
  return null;
}

function SignerChip({ label, ok }: { label: string; ok: boolean }) {
  return (
    <div className="flex items-center justify-between rounded-md border px-3 py-2" style={{ borderColor: "var(--line)" }}>
      <span className="font-medium">{label}</span>
      {ok ? <span className="badge badge-ok">Signé</span> : <span className="badge badge-neutral">En attente</span>}
    </div>
  );
}
