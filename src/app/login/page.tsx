"use client";
import { useState } from "react";
import { BrandMark } from "@/components/AppHeader";

export default function LoginPage() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const fd = new FormData(e.currentTarget);
    const res = await fetch("/api/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: fd.get("username"), password: fd.get("password") }),
    });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) return setError(data.error ?? "Erreur");
    window.location.href = data.redirect;
  }

  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <BrandMark size={48} />
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Espace location</h1>
            <p className="mt-1 text-sm muted">Contrat de bail et état des lieux, signés en ligne.</p>
          </div>
        </div>

        <form onSubmit={submit} className="card flex flex-col gap-4">
          <label className="field">
            <span>Identifiant</span>
            <input name="username" autoCapitalize="none" autoComplete="username" required />
          </label>
          <label className="field">
            <span>Mot de passe</span>
            <input name="password" type="password" autoComplete="current-password" required />
          </label>
          {error && <p className="notice notice-warn">{error}</p>}
          <button className="btn-primary mt-1" disabled={busy}>
            {busy ? "Connexion…" : "Se connecter"}
          </button>
        </form>

        <p className="flex items-center justify-center gap-1.5 text-xs muted">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
            <rect x="4" y="11" width="16" height="10" rx="2" />
            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
          </svg>
          Espace privé, réservé au bailleur et au locataire
        </p>
      </div>
    </main>
  );
}
