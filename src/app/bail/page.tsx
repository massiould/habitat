"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import LeasePreview from "@/components/LeasePreview";
import SignaturePad from "@/components/SignaturePad";
import AppHeader from "@/components/AppHeader";
import type { LeaseFieldDef, Section } from "@/lib/lease/template";

type Data = {
  role: "OWNER" | "TENANT";
  locked: boolean;
  hasPdf: boolean;
  inventoryHasPdf: boolean;
  fieldDefs: LeaseFieldDef[];
  fields: Record<string, string>;
  names: { owner: string; tenant: string };
  missing: { OWNER: string[]; TENANT: string[] };
  sections: Section[];
  signatures: { role: "OWNER" | "TENANT"; signerName: string; signedAt: string }[];
};

export default function BailPage() {
  const [data, setData] = useState<Data | null>(null);
  const [saving, setSaving] = useState<Record<string, "saving" | "saved" | "error">>({});
  const [png, setPng] = useState<string | null>(null);
  const [mention, setMention] = useState("");
  const [signerName, setSignerName] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await fetch("/api/lease", { cache: "no-store" });
    if (r.status === 401) return (window.location.href = "/login");
    const d: Data = await r.json();
    setData(d);
    setSignerName((n) => n || (d.role === "OWNER" ? d.names.owner : d.names.tenant).replace(/^(Madame|Monsieur)\s+/, ""));
  }, []);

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
    const r = await fetch("/api/lease/fields", { method: "PATCH", body: JSON.stringify({ key, value }) });
    setSaving((s) => ({ ...s, [key]: r.ok ? "saved" : "error" }));
    if (r.ok) await load();
  }

  async function sign() {
    setBusy(true);
    setMsg("");
    const r = await fetch("/api/lease/sign", { method: "POST", body: JSON.stringify({ signerName, mention, imagePng: png }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setMsg(d.error ?? "Erreur");
    setMsg(d.pdfError ?? "Signature enregistrée.");
    await load();
  }

  if (!data) return <main className="flex min-h-dvh items-center justify-center text-sm muted">Chargement…</main>;
  const mine = data.fieldDefs.filter((f) => f.filledBy === data.role);
  const mySig = data.signatures.find((s) => s.role === data.role);
  const otherSig = data.signatures.find((s) => s.role !== data.role);
  const allMissing = [...data.missing.OWNER, ...data.missing.TENANT];
  const myMissing = data.missing[data.role];
  const ownerSigned = data.signatures.some((s) => s.role === "OWNER");
  const tenantSigned = data.signatures.some((s) => s.role === "TENANT");

  return (
    <>
      <AppHeader links={data.role === "OWNER" ? [{ href: "/admin", label: "Tableau de bord" }] : []} />
      <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 pt-8 pb-24">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="eyebrow">{data.role === "OWNER" ? "Espace bailleur" : "Espace locataire"}</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">Contrat de location</h1>
            <p className="mt-1 text-sm muted">Logement meublé · {data.names.owner} → {data.names.tenant}</p>
          </div>
          {data.locked ? <span className="badge badge-ok">Signé par les deux parties</span> : <span className="badge badge-wait">En attente de signature</span>}
        </div>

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
              <p className="font-semibold">Le bail est signé par les deux parties.</p>
              <p className="mt-0.5">Téléchargez-le et conservez-en une copie : il contient ses annexes.</p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              {data.hasPdf && <a className="btn-primary flex-1" href="/api/lease/download">Télécharger le bail signé (PDF)</a>}
              {data.inventoryHasPdf && <a className="btn flex-1" href="/api/inventory/download">Télécharger l&apos;état des lieux d&apos;entrée</a>}
            </div>
          </section>
        )}

        {!data.locked && (
          <section className="card flex flex-col gap-5">
            <SectionTitle n={1} title="Vos informations" subtitle="Elles figureront dans le bail. Les champs marqués * sont obligatoires." done={myMissing.length === 0} />
            <div className="grid gap-4 sm:grid-cols-2">
              {mine.map((f) => (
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
              ))}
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
            <a className="btn shrink-0 px-3 py-2 text-sm" href="/api/lease/pdf" target="_blank">Aperçu PDF</a>
          </div>
          <div className="paper">
            <LeasePreview sections={data.sections} />
          </div>
        </section>

        {!data.locked && (
          <section className="card flex flex-col gap-5">
            <SectionTitle n={3} title="Signature" subtitle="Signature électronique, valant paraphe de chaque page et des annexes." done={!!mySig} />
            <div className="grid grid-cols-2 gap-2 text-sm">
              <SignerChip label="Bailleur" ok={ownerSigned} />
              <SignerChip label="Locataire" ok={tenantSigned} />
            </div>
            {allMissing.length > 0 ? (
              <div className="notice notice-warn">
                <p className="font-semibold">Avant de signer, il reste à compléter :</p>
                <p className="mt-0.5">{allMissing.join(", ")}.</p>
              </div>
            ) : mySig ? (
              <div className="notice notice-ok">
                Vous avez signé le {new Date(mySig.signedAt).toLocaleString("fr-FR")}.{" "}
                {otherSig ? "" : "En attente de la signature de l'autre partie."}
              </div>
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
                <button className="btn-primary" disabled={busy || !png || !mention || !signerName} onClick={sign}>
                  {busy ? "Signature en cours…" : "Signer le bail"}
                </button>
              </>
            )}
            {msg && <p className="notice notice-info">{msg}</p>}
          </section>
        )}
      </main>
    </>
  );
}

function Step({ n, label, done }: { n: number; label: string; done: boolean }) {
  return (
    <li className="flex items-center gap-2 rounded-[10px] border bg-white px-2.5 py-2" style={{ borderColor: "var(--line)" }}>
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
    <div className="flex items-center justify-between rounded-[10px] border px-3 py-2" style={{ borderColor: "var(--line)" }}>
      <span className="font-medium">{label}</span>
      {ok ? <span className="badge badge-ok">Signé</span> : <span className="badge badge-neutral">En attente</span>}
    </div>
  );
}
