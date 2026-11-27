"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import LeasePreview from "@/components/LeasePreview";
import SignaturePad from "@/components/SignaturePad";
import LogoutButton from "@/components/LogoutButton";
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

  if (!data) return <main className="p-4">Chargement…</main>;
  const mine = data.fieldDefs.filter((f) => f.filledBy === data.role);
  const mySig = data.signatures.find((s) => s.role === data.role);
  const otherSig = data.signatures.find((s) => s.role !== data.role);
  const allMissing = [...data.missing.OWNER, ...data.missing.TENANT];

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-6 p-4 pb-24">
      <header className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Contrat de location</h1>
        <div className="flex gap-4">
          {data.role === "OWNER" && <a className="text-sm underline" href="/admin">Tableau de bord</a>}
          <LogoutButton />
        </div>
      </header>

      {data.locked && (
        <div className="card flex flex-col gap-2 border-green-600">
          <p className="font-medium">Le bail est signé par les deux parties.</p>
          <p className="text-sm">Téléchargez-le et gardez-en une copie : il contient ses annexes.</p>
          {data.hasPdf && <a className="btn-primary text-center" href="/api/lease/download">Télécharger le bail signé (PDF)</a>}
          {data.inventoryHasPdf && <a className="btn text-center" href="/api/inventory/download">Télécharger l&apos;état des lieux d&apos;entrée (PDF)</a>}
        </div>
      )}

      {!data.locked && (
        <section className="card flex flex-col gap-4">
          <h2 className="font-semibold">1. Vos informations</h2>
          {mine.map((f) => (
            <label key={f.key} className="field">
              <span>
                {f.label} {f.required && "*"}{" "}
                {saving[f.key] === "saving" && "· enregistrement…"}
                {saving[f.key] === "saved" && "· enregistré ✓"}
                {saving[f.key] === "error" && <b className="text-red-700">· erreur</b>}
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
          <p className="text-sm" style={{ color: "var(--muted)" }}>
            Chaque champ est enregistré automatiquement (vérifiez la mention « enregistré ✓ »). Modifier un champ après une signature annule les signatures.
          </p>
        </section>
      )}

      <section className="card flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">{data.locked ? "Le bail" : "2. Relisez le bail"}</h2>
          <a className="text-sm underline" href="/api/lease/pdf" target="_blank">Aperçu PDF</a>
        </div>
        <LeasePreview sections={data.sections} />
      </section>

      {!data.locked && (
        <section className="card flex flex-col gap-4">
          <h2 className="font-semibold">3. Signature</h2>
          <p className="text-sm">
            Bailleur : {data.signatures.some((s) => s.role === "OWNER") ? "signé ✓" : "pas encore signé"} · Locataire :{" "}
            {data.signatures.some((s) => s.role === "TENANT") ? "signé ✓" : "pas encore signé"}
          </p>
          {allMissing.length > 0 ? (
            <p className="text-amber-800">Avant de signer, il reste à compléter : {allMissing.join(", ")}.</p>
          ) : mySig ? (
            <p>
              Vous avez signé le {new Date(mySig.signedAt).toLocaleString("fr-FR")}.{" "}
              {otherSig ? "" : "En attente de la signature de l'autre partie."}
            </p>
          ) : (
            <>
              <label className="field">
                <span>Votre nom et prénom</span>
                <input value={signerName} onChange={(e) => setSignerName(e.target.value)} />
              </label>
              <label className="field">
                <span>Recopiez « Lu et approuvé »</span>
                <input value={mention} onChange={(e) => setMention(e.target.value)} placeholder="Lu et approuvé" />
              </label>
              <SignaturePad onChange={setPng} />
              <button className="btn-primary" disabled={busy || !png || !mention || !signerName} onClick={sign}>
                {busy ? "Envoi…" : "Signer le bail"}
              </button>
            </>
          )}
          {msg && <p>{msg}</p>}
        </section>
      )}
    </main>
  );
}
