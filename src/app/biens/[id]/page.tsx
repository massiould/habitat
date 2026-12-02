"use client";
import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import AppShell from "@/components/AppShell";
import { DESCRIPTION_KEYS, OWNER_KEYS } from "@/lib/property";
import { LABELS, OWNER_LABELS } from "@/lib/lease/labels";
import InventoryTemplateEditor from "@/components/InventoryTemplateEditor";
import { STARTER_STRUCTURE, type InventoryStructure, type Room } from "@/lib/inventory/template";

type Unit = { id: string; label: string; description: string; rooms: unknown };
type Property = {
  id: string;
  label: string;
  address: string;
  rentalMode: "ENTIER" | "CHAMBRES";
  owner: Record<string, string>;
  description: Record<string, string>;
  inventoryTemplate: InventoryStructure | null;
  units: Unit[];
  leases: { id: string; unitId: string | null; status: "BROUILLON" | "SIGNE"; tenantNames: string }[];
};

const json = { "content-type": "application/json" };

export default function BienPage() {
  const { id } = useParams<{ id: string }>();
  const [p, setP] = useState<Property | null>(null);
  const [failed, setFailed] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const r = await fetch(`/api/properties/${encodeURIComponent(id)}`, { cache: "no-store" });
    if (r.status === 401) return (window.location.href = "/login");
    if (r.status === 403) return (window.location.href = "/bail");
    if (!r.ok) return setFailed(true);
    setP(await r.json());
  }, [id]);
  useEffect(() => {
    load().catch(() => setFailed(true));
  }, [load]);

  /** Envoie une modification ; recharge si besoin. Renvoie vrai si enregistré. */
  async function send(url: string, method: string, body: unknown, reload = false): Promise<boolean> {
    setMessage(null);
    try {
      const r = await fetch(url, { method, headers: json, body: JSON.stringify(body) });
      if (!r.ok) {
        setMessage({ ok: false, text: (await r.json().catch(() => null))?.error ?? "Enregistrement impossible." });
        return false;
      }
      setMessage({ ok: true, text: "Enregistré." });
      if (reload) await load();
      return true;
    } catch {
      setMessage({ ok: false, text: "Enregistrement impossible. Réessayez." });
      return false;
    }
  }
  const base = `/api/properties/${encodeURIComponent(id)}`;
  const patch = (body: unknown, reload = false) => send(base, "PATCH", body, reload);

  if (failed)
    return (
      <AppShell title="Bien" active="biens" role="OWNER">
        <p className="notice notice-warn">Bien introuvable ou chargement impossible.</p>
      </AppShell>
    );
  if (!p) return <main className="flex min-h-dvh items-center justify-center text-sm muted">Chargement…</main>;

  return (
    <AppShell title={p.label} active="biens" role="OWNER">
      <Link href="/biens" className="link text-sm">← Mes biens</Link>
      {message && <p className={`notice ${message.ok ? "notice-ok" : "notice-warn"}`} role="status">{message.text}</p>}

      <section className="card flex flex-col gap-4">
        <h2 className="card-title">Bien</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="field">
            <span>Nom du bien</span>
            <input defaultValue={p.label} maxLength={120} onBlur={(e) => e.target.value !== p.label && patch({ label: e.target.value }, true)} />
          </label>
          <label className="field">
            <span>Adresse</span>
            <input defaultValue={p.address} maxLength={500} onBlur={(e) => e.target.value !== p.address && patch({ address: e.target.value }, true)} />
          </label>
        </div>
      </section>

      <section className="card flex flex-col gap-4">
        <h2 className="card-title">Bailleur</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          {OWNER_KEYS.map((k) => (
            <label key={k} className="field">
              <span>{OWNER_LABELS[k]}</span>
              <input defaultValue={p.owner[k] ?? ""} maxLength={500} onBlur={(e) => e.target.value !== (p.owner[k] ?? "") && patch({ owner: { [k]: e.target.value } }, true)} />
            </label>
          ))}
        </div>
      </section>

      <section className="card flex flex-col gap-4">
        <h2 className="card-title">Logement</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          {DESCRIPTION_KEYS.map((k) => (
            <label key={k} className="field">
              <span>{LABELS[k] ?? k}</span>
              <input defaultValue={p.description[k] ?? ""} maxLength={500} onBlur={(e) => e.target.value !== (p.description[k] ?? "") && patch({ description: { [k]: e.target.value } }, true)} />
            </label>
          ))}
        </div>
      </section>

      {p.rentalMode === "CHAMBRES" && <UnitsCard p={p} base={base} send={send} />}

      <section className="card flex flex-col gap-3">
        <h2 className="card-title">État des lieux</h2>
        <p className="text-sm muted">
          Structure proposée pour les nouveaux baux de ce bien. Les états des lieux déjà créés ne changent pas.
          {p.inventoryTemplate ? "" : " Modèle de départ affiché : enregistrez pour le personnaliser."}
        </p>
        <InventoryTemplateEditor
          mode="full"
          initial={p.inventoryTemplate ?? STARTER_STRUCTURE}
          onSave={(structure) => send(`${base}/inventory-template`, "PUT", { structure }, true)}
        />
      </section>

      <AnnexesCard base={base} setMessage={setMessage} />

      <section className="card flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="card-title">Baux</h2>
          {p.rentalMode === "ENTIER" && <NewLeaseButton base={base} setMessage={setMessage} />}
        </div>
        {p.rentalMode === "CHAMBRES" && <NewLeaseButton base={base} setMessage={setMessage} units={p.units} />}
        {p.leases.length === 0 && <p className="text-sm muted">Aucun bail pour ce bien.</p>}
        <ul className="flex flex-col gap-2">
          {p.leases.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 truncate text-sm">
                {l.tenantNames || "Locataire à renseigner"}
                {l.unitId && <span className="muted"> · {p.units.find((u) => u.id === l.unitId)?.label}</span>}
              </span>
              <span className="flex items-center gap-2">
                <span className={`badge ${l.status === "SIGNE" ? "badge-ok" : "badge-wait"}`}>{l.status === "SIGNE" ? "Signé" : "Brouillon"}</span>
                <a href={`/admin?bail=${encodeURIComponent(l.id)}`} className="btn">Ouvrir</a>
              </span>
            </li>
          ))}
        </ul>
      </section>
    </AppShell>
  );
}

/** Crée un bail sur le bien (en mode CHAMBRES, pour la chambre choisie) puis ouvre son tableau de bord. */
function NewLeaseButton({ base, setMessage, units }: { base: string; setMessage: (m: { ok: boolean; text: string } | null) => void; units?: Unit[] }) {
  const [unitId, setUnitId] = useState("");
  const [busy, setBusy] = useState(false);
  async function create() {
    setMessage(null);
    setBusy(true);
    try {
      const r = await fetch(`${base}/leases`, { method: "POST", headers: json, body: JSON.stringify(units ? { unitId } : {}) });
      const d = await r.json().catch(() => null);
      if (!r.ok) return setMessage({ ok: false, text: d?.error ?? "Création impossible." });
      window.location.href = `/admin?bail=${encodeURIComponent(d.id)}`;
    } catch {
      setMessage({ ok: false, text: "Création impossible. Réessayez." });
    } finally {
      setBusy(false);
    }
  }
  if (!units) return <button className="btn-primary" disabled={busy} onClick={create}>Nouveau bail</button>;
  if (units.length === 0) return <p className="text-sm muted">Ajoutez d&apos;abord une chambre pour créer un bail.</p>;
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="field min-w-0 flex-1">
        <span>Chambre du nouveau bail</span>
        <select value={unitId} onChange={(e) => setUnitId(e.target.value)}>
          <option value="">Choisir une chambre…</option>
          {units.map((u) => (
            <option key={u.id} value={u.id}>{u.label}</option>
          ))}
        </select>
      </label>
      <button className="btn-primary" disabled={busy || !unitId} onClick={create}>Nouveau bail</button>
    </div>
  );
}

function UnitsCard({ p, base, send }: { p: Property; base: string; send: (url: string, method: string, body: unknown, reload?: boolean) => Promise<boolean> }) {
  const [name, setName] = useState("");
  const hasLease = (unitId: string) => p.leases.some((l) => l.unitId === unitId);
  return (
    <section className="card flex flex-col gap-4">
      <h2 className="card-title">Chambres</h2>
      {p.units.length === 0 && <p className="text-sm muted">Aucune chambre pour l&apos;instant.</p>}
      {p.units.map((u) => (
        <div key={u.id} className="flex flex-col gap-3 rounded-md border p-3" style={{ borderColor: "var(--line)" }}>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="field">
              <span>Nom</span>
              <input defaultValue={u.label} maxLength={120} onBlur={(e) => e.target.value !== u.label && e.target.value.trim() && send(`${base}/units`, "PATCH", { id: u.id, label: e.target.value }, true)} />
            </label>
            <label className="field">
              <span>Description</span>
              <input defaultValue={u.description} maxLength={500} onBlur={(e) => e.target.value !== u.description && send(`${base}/units`, "PATCH", { id: u.id, description: e.target.value }, true)} />
            </label>
          </div>
          <details>
            <summary className="cursor-pointer text-sm font-medium">Pièces de la chambre</summary>
            <div className="pt-3">
              <InventoryTemplateEditor
                mode="rooms"
                initial={(Array.isArray(u.rooms) ? u.rooms : []) as Room[]}
                onSave={(rooms) => send(`${base}/inventory-template`, "PUT", { unitId: u.id, rooms }, true)}
              />
            </div>
          </details>
          <button
            className="btn self-start"
            disabled={hasLease(u.id)}
            title={hasLease(u.id) ? "Cette chambre a un bail" : undefined}
            onClick={() => confirm(`Supprimer « ${u.label} » ?`) && send(`${base}/units`, "DELETE", { id: u.id }, true)}
          >
            Supprimer
          </button>
        </div>
      ))}
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await send(`${base}/units`, "POST", { label: name }, true)) setName("");
        }}
      >
        <label className="field min-w-0 flex-1">
          <span>Nouvelle chambre</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Ex. Chambre 1" />
        </label>
        <button className="btn-primary" disabled={!name.trim()}>Ajouter</button>
      </form>
    </section>
  );
}

function AnnexesCard({ base, setMessage }: { base: string; setMessage: (m: { ok: boolean; text: string } | null) => void }) {
  const [annexes, setAnnexes] = useState<{ id: string; title: string; position: number }[] | null>(null);
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await fetch(`${base}/annexes`, { cache: "no-store" });
    if (r.ok) setAnnexes((await r.json()).annexes);
  }, [base]);
  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  async function call(init: RequestInit, okText: string) {
    setMessage(null);
    setBusy(true);
    try {
      const r = await fetch(`${base}/annexes`, init);
      if (!r.ok) return setMessage({ ok: false, text: (await r.json().catch(() => null))?.error ?? "Opération impossible." });
      setMessage({ ok: true, text: okText });
      await load();
      return true;
    } catch {
      setMessage({ ok: false, text: "Opération impossible. Réessayez." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card flex flex-col gap-3">
      <h2 className="card-title">Annexes</h2>
      <p className="text-sm muted">PDF joints à la suite de chaque bail signé de ce bien (notice d&apos;information, diagnostics…). Un bail déjà signé garde ses annexes.</p>
      {annexes && annexes.length === 0 && <p className="text-sm muted">Aucune annexe.</p>}
      <ul className="flex flex-col gap-2">
        {annexes?.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 truncate text-sm">{a.position}. {a.title}</span>
            <span className="flex gap-2">
              <a className="btn" href={`/api/annexes/${encodeURIComponent(a.id)}/download`}>Télécharger</a>
              <button
                className="btn"
                disabled={busy}
                onClick={() => confirm(`Retirer l'annexe « ${a.title} » des prochains baux ?`) && call({ method: "DELETE", headers: json, body: JSON.stringify({ id: a.id }) }, "Annexe retirée.")}
              >
                Supprimer
              </button>
            </span>
          </li>
        ))}
      </ul>
      <form
        className="flex flex-col gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!file) return;
          const body = new FormData();
          body.set("title", title);
          body.set("file", file);
          if (await call({ method: "POST", body }, "Annexe ajoutée.")) {
            setTitle("");
            setFile(null);
            (e.target as HTMLFormElement).reset();
          }
        }}
      >
        <label className="field">
          <span>Titre</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="Ex. Notice d'information" />
        </label>
        <label className="field">
          <span>Fichier PDF (10 Mo au plus)</span>
          <input type="file" accept="application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
        <button className="btn-primary self-start" disabled={busy || !file || !title.trim()}>Ajouter l&apos;annexe</button>
      </form>
    </section>
  );
}
