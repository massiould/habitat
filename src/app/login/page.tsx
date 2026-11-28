"use client";
import { useState } from "react";
import { Logo } from "@/components/AppShell";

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
    // retour à la page demandée avant la connexion (chemin interne uniquement)
    const next = new URLSearchParams(window.location.search).get("next");
    const safe = next && next.startsWith("/") && !next.startsWith("//") ? next : null;
    window.location.href = data.redirect === "/bienvenue" || !safe ? data.redirect : safe;
  }

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-4 py-10" style={{ background: "var(--navy)" }}>
      <div className="flex w-full max-w-sm flex-col items-center gap-6">
        <Logo />
        <form onSubmit={submit} className="flex w-full flex-col gap-4 rounded-lg bg-white p-6 shadow-xl">
          <div>
            <h1 className="text-xl font-medium">Connexion</h1>
            <p className="mt-0.5 text-sm muted">Espace privé du bailleur et du locataire</p>
          </div>
          <label className="field">
            <span>Identifiant</span>
            <input name="username" autoCapitalize="none" autoComplete="username" required />
          </label>
          <label className="field">
            <span>Mot de passe</span>
            <input name="password" type="password" autoComplete="current-password" required />
          </label>
          {error && <p className="notice notice-warn">{error}</p>}
          <button className="btn-primary mt-1 py-3" disabled={busy}>
            {busy ? "Connexion…" : "Se connecter"}
          </button>
        </form>
        <p className="text-xs text-white/60">Contrat de location et état des lieux, signés en ligne</p>
      </div>
    </main>
  );
}
