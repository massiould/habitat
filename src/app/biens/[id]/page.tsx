"use client";
import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import AppShell from "@/components/AppShell";
import { DESCRIPTION_KEYS, OWNER_KEYS } from "@/lib/property";
import { LABELS, OWNER_LABELS } from "@/lib/lease/labels";

type Unit = { id: string; label: string; description: string; rooms: unknown };
type Property = {
  id: string;
  label: string;
  address: string;
  rentalMode: "ENTIER" | "CHAMBRES";
  owner: Record<string, string>;
  description: Record<string, string>;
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
      <a href="/biens" className="link text-sm">← Mes biens</a>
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
              <input defaultValue={p.owner[k] ?? ""} maxLength={500} onBlur={(e) => e.target.value !== (p.owner[k] ?? "") && patch({ owner: { [k]: e.target.value } })} />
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
              <input defaultValue={p.description[k] ?? ""} maxLength={500} onBlur={(e) => e.target.value !== (p.description[k] ?? "") && patch({ description: { [k]: e.target.value } })} />
            </label>
          ))}
        </div>
      </section>

      {p.rentalMode === "CHAMBRES" && <UnitsCard p={p} base={base} send={send} />}

      <section className="card flex flex-col gap-3">
        <h2 className="card-title">Baux</h2>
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
              <input defaultValue={u.description} maxLength={500} onBlur={(e) => e.target.value !== u.description && send(`${base}/units`, "PATCH", { id: u.id, description: e.target.value })} />
            </label>
          </div>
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
