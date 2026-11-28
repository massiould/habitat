"use client";
import { useCallback, useEffect, useState } from "react";
import { Logo } from "@/components/AppShell";

type Me = { role: "OWNER" | "TENANT"; needsOnboarding: boolean; emailVerified: boolean; mustChangePassword: boolean; email: string | null; pendingEmail: string | null };

async function post(url: string, body: unknown) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  return { ok: r.ok, ...d } as { ok: boolean; error?: string; redirect?: string; email?: string };
}

export default function BienvenuePage() {
  const [me, setMe] = useState<Me | null>(null);
  const [step, setStep] = useState<"email" | "code" | "password">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [err, setErr] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
  const changeEmail = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("email");

  const load = useCallback(async () => {
    const r = await fetch("/api/me", { cache: "no-store" });
    if (r.status === 401) return (window.location.href = "/login");
    const m: Me = await r.json();
    if (m.role === "OWNER") return (window.location.href = "/admin");
    if (!m.needsOnboarding && !changeEmail) return (window.location.href = "/bail");
    setMe(m);
    setEmail((e) => e || m.pendingEmail || m.email || "");
    setStep(m.emailVerified && !changeEmail ? "password" : m.pendingEmail ? "code" : "email");
  }, [changeEmail]);

  useEffect(() => {
    load();
  }, [load]);

  async function sendCode(e?: React.FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setErr("");
    const r = await post("/api/onboarding/email", { email });
    setBusy(false);
    if (!r.ok) return setErr(r.error ?? "Erreur");
    setInfo(`Un code à 6 chiffres vient d'être envoyé à ${email.trim().toLowerCase()}. Pensez à regarder dans les spams.`);
    setCode("");
    setStep("code");
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    const r = await post("/api/onboarding/verify", { code });
    setBusy(false);
    if (!r.ok) return setErr(r.error ?? "Erreur");
    setInfo("");
    if (me?.mustChangePassword) setStep("password");
    else window.location.href = "/bail";
  }

  async function savePassword(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    if (pw.length < 8) return setErr("Le mot de passe doit contenir au moins 8 caractères");
    if (pw !== pw2) return setErr("Les deux mots de passe ne sont pas identiques");
    setBusy(true);
    const r = await post("/api/onboarding/password", { password: pw });
    setBusy(false);
    if (!r.ok) return setErr(r.error ?? "Erreur");
    window.location.href = r.redirect ?? "/bail";
  }

  const steps = changeEmail && me && !me.mustChangePassword ? ["Email", "Code"] : ["Email", "Code", "Mot de passe"];
  const current = step === "email" ? 0 : step === "code" ? 1 : 2;

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-4 py-10" style={{ background: "var(--navy)" }}>
      <div className="flex w-full max-w-sm flex-col items-center gap-6">
        <Logo />
        <div className="flex w-full flex-col gap-5 rounded-lg bg-white p-6 shadow-xl">
          <div>
            <h1 className="text-xl font-medium">{changeEmail ? "Changer d'adresse email" : "Bienvenue"}</h1>
            <p className="mt-1 text-sm muted">
              {changeEmail ? "Confirmez votre nouvelle adresse avec un code." : "Avant d'accéder au bail, confirmez votre email puis choisissez votre mot de passe personnel."}
            </p>
          </div>

          <ol className="flex gap-2 text-xs">
            {steps.map((s, i) => (
              <li key={s} className="flex flex-1 items-center gap-1.5">
                <span className={`step-num h-5! w-5! text-[11px]! ${i < current ? "done" : ""}`} style={i > current ? { background: "var(--line-strong)" } : {}}>
                  {i < current ? "✓" : i + 1}
                </span>
                <span className={i === current ? "font-medium" : "muted"}>{s}</span>
              </li>
            ))}
          </ol>

          {!me ? (
            <p className="text-sm muted">Chargement…</p>
          ) : step === "email" ? (
            <form onSubmit={sendCode} className="flex flex-col gap-4">
              <label className="field">
                <span>Votre adresse email</span>
                <input type="email" inputMode="email" autoComplete="email" autoCapitalize="none" required value={email} onChange={(e) => setEmail(e.target.value)} />
              </label>
              <p className="text-xs muted">Elle servira à vous envoyer le bail et l&apos;état des lieux signés, et vous pourrez l&apos;utiliser pour vous connecter.</p>
              {err && <p className="notice notice-warn">{err}</p>}
              <button className="btn-primary py-3" disabled={busy || !email}>{busy ? "Envoi…" : "Recevoir un code"}</button>
            </form>
          ) : step === "code" ? (
            <form onSubmit={verify} className="flex flex-col gap-4">
              {info && <p className="notice notice-info">{info}</p>}
              {!info && me.pendingEmail && <p className="notice notice-info">Un code a été envoyé à {me.pendingEmail}.</p>}
              <label className="field">
                <span>Code reçu par email</span>
                <input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  className="text-center font-mono text-2xl! tracking-[0.4em]"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  required
                />
              </label>
              {err && <p className="notice notice-warn">{err}</p>}
              <button className="btn-primary py-3" disabled={busy || code.length !== 6}>{busy ? "Vérification…" : "Valider"}</button>
              <div className="flex justify-between text-sm">
                <button type="button" className="link" onClick={() => { setErr(""); setStep("email"); }}>Modifier l&apos;email</button>
                <button type="button" className="link" disabled={busy} onClick={() => sendCode()}>Renvoyer un code</button>
              </div>
            </form>
          ) : (
            <form onSubmit={savePassword} className="flex flex-col gap-4">
              <p className="notice notice-ok">Email vérifié : {me.email ?? email}</p>
              <label className="field">
                <span>Nouveau mot de passe (8 caractères minimum)</span>
                <input type="password" autoComplete="new-password" required value={pw} onChange={(e) => setPw(e.target.value)} />
              </label>
              <label className="field">
                <span>Confirmez le mot de passe</span>
                <input type="password" autoComplete="new-password" required value={pw2} onChange={(e) => setPw2(e.target.value)} />
              </label>
              {err && <p className="notice notice-warn">{err}</p>}
              <button className="btn-primary py-3" disabled={busy}>{busy ? "Enregistrement…" : "Enregistrer et accéder au bail"}</button>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}
