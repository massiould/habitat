"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import AppShell from "@/components/AppShell";

type Property = {
  id: string;
  label: string;
  address: string;
  rentalMode: "ENTIER" | "CHAMBRES";
  leases: { id: string; status: "BROUILLON" | "SIGNE"; tenantNames: string }[];
};

export default function BiensPage() {
  const [properties, setProperties] = useState<Property[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    fetch("/api/properties", { cache: "no-store" })
      .then(async (r) => {
        if (r.status === 401) return (window.location.href = "/login");
        if (r.status === 403) return (window.location.href = "/bail");
        if (!r.ok) return setFailed(true);
        setProperties((await r.json()).properties);
      })
      .catch(() => setFailed(true));
  }, []);
  if (failed)
    return (
      <AppShell title="Mes biens" active="biens" role="OWNER">
        <p className="notice notice-warn">Impossible de charger vos biens. Réessayez.</p>
      </AppShell>
    );
  if (!properties) return <main className="flex min-h-dvh items-center justify-center text-sm muted">Chargement…</main>;
  return (
    <AppShell title="Mes biens" active="biens" role="OWNER">
      <Link href="/biens/nouveau" className="btn-primary self-start">Ajouter un bien</Link>
      {properties.length === 0 && <p className="notice notice-info">Aucun bien pour l&apos;instant.</p>}
      {properties.map((p) => (
        <section key={p.id} className="card flex flex-col gap-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="card-title"><a href={`/biens/${encodeURIComponent(p.id)}`} className="link">{p.label}</a></h2>
              {p.address && <p className="text-sm muted">{p.address}</p>}
            </div>
            <span className="badge badge-neutral">{p.rentalMode === "CHAMBRES" ? "Par chambres" : "En entier"}</span>
          </div>
          <ul className="flex flex-col gap-2">
            {p.leases.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 truncate text-sm">{l.tenantNames || "Locataire à renseigner"}</span>
                <span className="flex items-center gap-2">
                  <span className={`badge ${l.status === "SIGNE" ? "badge-ok" : "badge-wait"}`}>{l.status === "SIGNE" ? "Signé" : "Brouillon"}</span>
                  <a href={`/admin?bail=${encodeURIComponent(l.id)}`} className="btn">Ouvrir</a>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </AppShell>
  );
}
