"use client";
import { useEffect, useState } from "react";

type LeaseItem = { id: string; label: string; address: string; status: "BROUILLON" | "SIGNE" };

/** Page affichée sur une réponse 409 (plusieurs baux accessibles) : la personne choisit celui à ouvrir (`?bail=<id>`). */
export default function LeaseChooser() {
  const [leases, setLeases] = useState<LeaseItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    fetch("/api/me/leases", { cache: "no-store" })
      .then(async (r) => (r.ok ? setLeases((await r.json()).leases) : setFailed(true)))
      .catch(() => setFailed(true));
  }, []);
  const path = typeof window !== "undefined" ? window.location.pathname : "";
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col gap-4 px-4 py-8">
      <section className="card flex flex-col gap-3">
        <div>
          <h2 className="card-title">Choisissez un bail</h2>
          <p className="text-sm muted">Vous avez accès à plusieurs baux : précisez lequel ouvrir.</p>
        </div>
        {failed && <p className="notice notice-warn">Impossible de charger vos baux. Réessayez.</p>}
        {!leases && !failed && <p className="text-sm muted">Chargement…</p>}
        {leases && (
          <ul className="flex flex-col gap-2">
            {leases.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{l.label}</span>
                  {l.address && <span className="block truncate text-xs muted">{l.address}</span>}
                </span>
                <span className="flex items-center gap-2">
                  <span className={`badge ${l.status === "SIGNE" ? "badge-ok" : "badge-wait"}`}>{l.status === "SIGNE" ? "Signé" : "Brouillon"}</span>
                  <a className="btn" href={`${path}?bail=${encodeURIComponent(l.id)}`}>Ouvrir</a>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
