"use client";
import { useState } from "react";
import Link from "next/link";
import AppShell from "@/components/AppShell";

export default function NouveauBienPage() {
  const [label, setLabel] = useState("");
  const [address, setAddress] = useState("");
  const [rentalMode, setRentalMode] = useState<"ENTIER" | "CHAMBRES">("ENTIER");
  const [defaultLeaseType, setDefaultLeaseType] = useState<"MEUBLE" | "VIDE">("MEUBLE");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/properties", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ label, address, rentalMode, defaultLeaseType }),
      });
      if (r.status === 401) return (window.location.href = "/login");
      if (!r.ok) {
        setError((await r.json().catch(() => null))?.error ?? "Impossible de créer le bien.");
        return;
      }
      const { id } = await r.json();
      window.location.href = `/biens/${encodeURIComponent(id)}`;
    } catch {
      setError("Impossible de créer le bien. Réessayez.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell title="Ajouter un bien" active="biens" role="OWNER">
      <form onSubmit={submit} className="card flex flex-col gap-4">
        {error && <p className="notice notice-warn">{error}</p>}
        <label className="field">
          <span>Nom du bien</span>
          <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={120} required placeholder="Ex. T2 centre-ville" />
        </label>
        <label className="field">
          <span>Adresse</span>
          <input value={address} onChange={(e) => setAddress(e.target.value)} maxLength={500} />
        </label>
        <fieldset className="flex flex-col gap-2 text-sm">
          <legend className="mb-1 font-medium">Mode de location</legend>
          <label className="flex items-center gap-2">
            <input type="radio" name="mode" checked={rentalMode === "ENTIER"} onChange={() => setRentalMode("ENTIER")} />
            Loué en entier
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="mode" checked={rentalMode === "CHAMBRES"} onChange={() => setRentalMode("CHAMBRES")} />
            Loué par chambres
          </label>
        </fieldset>
        <label className="field">
          <span>Type de bail par défaut</span>
          <select value={defaultLeaseType} onChange={(e) => setDefaultLeaseType(e.target.value as "MEUBLE" | "VIDE")}>
            <option value="MEUBLE">Meublé</option>
            <option value="VIDE">Vide</option>
          </select>
        </label>
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" disabled={busy || !label.trim()}>Créer le bien</button>
          <Link href="/biens" className="btn">Annuler</Link>
        </div>
      </form>
    </AppShell>
  );
}
