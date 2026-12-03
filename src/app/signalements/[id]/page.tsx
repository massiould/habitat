"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import AppShell from "@/components/AppShell";
import { useLeaseId, withBail } from "@/components/useLeaseId";
import { compressImage } from "@/components/compress-image";
import { PhotoPreviews, StatusBadge, errorOf, fmtDate, fmtDateTime, usePolling, type Status } from "@/components/IssueBits";
import { ISSUE_CATEGORIES, ISSUE_STATUS } from "@/lib/issue-labels";

type Message = { id: string; authorRole: "OWNER" | "TENANT" | null; authorName: string; body: string; createdAt: string; photoIds: string[]; mine: boolean };
type Detail = {
  id: string;
  propertyLabel: string;
  address: string;
  unitLabel: string;
  category: keyof typeof ISSUE_CATEGORIES;
  title: string;
  description: string;
  status: Status;
  createdAt: string;
  authorName: string;
  photoIds: string[];
  messages: Message[];
};

const Thumbs = ({ ids }: { ids: string[] }) =>
  ids.length ? (
    <div className="flex flex-wrap gap-2">
      {ids.map((p) => (
        <a key={p} href={`/api/issues/photos/${p}`} target="_blank" rel="noreferrer">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/issues/photos/${p}`} alt="Photo jointe" className="h-24 w-24 rounded-md border object-cover" style={{ borderColor: "var(--line)" }} />
        </a>
      ))}
    </div>
  ) : null;

export default function SignalementPage() {
  const { id } = useParams<{ id: string }>();
  const leaseId = useLeaseId();
  const [role, setRole] = useState<"OWNER" | "TENANT" | null>(null);
  const [d, setD] = useState<Detail | null>(null);
  const [state, setState] = useState<"loading" | "missing" | "failed" | "ok">("loading");
  const [body, setBody] = useState("");
  const [photo, setPhoto] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const count = useRef(0);

  useEffect(() => {
    fetch("/api/me", { cache: "no-store" }).then(async (r) => {
      if (r.status === 401) return (window.location.href = "/login");
      const x = await r.json();
      if (x.needsOnboarding) return (window.location.href = "/bienvenue");
      setRole(x.role);
    });
  }, []);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/issues/${encodeURIComponent(id)}`, { cache: "no-store" });
      if (r.status === 404) return setState("missing");
      if (!r.ok) return setState((s) => (s === "ok" ? s : "failed"));
      setD(await r.json());
      setState("ok");
    } catch {
      setState((s) => (s === "ok" ? s : "failed"));
    }
  }, [id]);
  useEffect(() => {
    load();
  }, [load]);
  usePolling(load);

  useEffect(() => {
    const n = d?.messages.length ?? 0;
    if (n > count.current) endRef.current?.scrollIntoView({ block: "end" });
    count.current = n;
  }, [d]);

  const back = withBail("/signalements", leaseId);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const fd = new FormData();
      fd.append("body", body);
      if (photo[0]) fd.append("photo", await compressImage(photo[0]), photo[0].name.replace(/\.\w+$/, "") + ".jpg");
      const r = await fetch(`/api/issues/${encodeURIComponent(id)}/messages`, { method: "POST", body: fd });
      if (!r.ok) return setErr(await errorOf(r));
      setBody("");
      setPhoto([]);
      await load();
    } catch {
      setErr("Envoi impossible. Vérifiez votre connexion.");
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(status: Status) {
    setErr(null);
    const r = await fetch(`/api/issues/${encodeURIComponent(id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) });
    if (!r.ok) setErr(await errorOf(r));
    await load();
  }

  if (!role || state === "loading") return <main className="flex min-h-dvh items-center justify-center text-sm muted">Chargement…</main>;
  if (state !== "ok" || !d)
    return (
      <AppShell title="Signalement" active="signalements" role={role}>
        <p className="notice notice-warn">{state === "missing" ? "Signalement introuvable." : "Impossible de charger ce signalement. Réessayez."}</p>
        <a href={back} className="link">← Retour aux signalements</a>
      </AppShell>
    );

  return (
    <AppShell title="Signalement" active="signalements" role={role}>
      <a href={back} className="link self-start text-sm">← Tous les signalements</a>
      <section className="card flex flex-col gap-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="card-title">{d.title}</h2>
            <p className="text-xs muted">
              {ISSUE_CATEGORIES[d.category]} · {d.propertyLabel}
              {d.unitLabel ? ` (${d.unitLabel})` : ""} · {fmtDate(d.createdAt)}
              {d.authorName ? ` · ${d.authorName}` : ""}
            </p>
          </div>
          {role === "OWNER" ? (
            <select aria-label="Statut" className="rounded-md border px-2 py-1 text-sm" style={{ borderColor: "var(--line)" }} value={d.status} onChange={(e) => changeStatus(e.target.value as Status)}>
              {Object.entries(ISSUE_STATUS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          ) : (
            <StatusBadge status={d.status} />
          )}
        </div>
        <p className="whitespace-pre-wrap text-sm">{d.description}</p>
        <Thumbs ids={d.photoIds} />
      </section>

      <section className="card flex flex-col gap-3">
        <h2 className="card-title">Échanges</h2>
        {d.messages.length === 0 && <p className="text-sm muted">Aucun message pour l&apos;instant.</p>}
        <ul className="flex flex-col gap-3">
          {d.messages.map((m) =>
            m.authorRole === null ? (
              <li key={m.id} className="self-center rounded-full px-3 py-1 text-xs muted" style={{ background: "#eef1f4" }}>
                {m.body} · {fmtDateTime(m.createdAt)}
              </li>
            ) : (
              <li key={m.id} className={`flex max-w-[85%] flex-col gap-1 rounded-lg px-3 py-2 text-sm ${m.mine ? "self-end" : "self-start"}`} style={{ background: m.mine ? "var(--info-soft)" : "#f1f3f6" }}>
                <span className="text-xs muted">{m.mine ? "Vous" : m.authorName || (m.authorRole === "OWNER" ? "Bailleur" : "Locataire")} · {fmtDateTime(m.createdAt)}</span>
                {m.body && <span className="whitespace-pre-wrap">{m.body}</span>}
                <Thumbs ids={m.photoIds} />
              </li>
            ),
          )}
        </ul>
        <div ref={endRef} />
        <form onSubmit={send} className="flex flex-col gap-2 border-t pt-3" style={{ borderColor: "var(--line)" }}>
          <label className="field">
            <span className="sr-only">Message</span>
            <textarea value={body} rows={3} maxLength={4000} placeholder="Votre message" onChange={(e) => setBody(e.target.value)} />
          </label>
          <PhotoPreviews files={photo} onRemove={() => setPhoto([])} />
          {err && <p className="notice notice-warn">{err}</p>}
          <div className="flex flex-wrap gap-2">
            <label className="btn cursor-pointer">
              Photo
              <input type="file" accept="image/*" hidden onChange={(e) => { setPhoto(e.target.files?.[0] ? [e.target.files[0]] : []); e.target.value = ""; }} />
            </label>
            <button className="btn-primary" disabled={busy || (!body.trim() && !photo.length)}>{busy ? "Envoi…" : "Envoyer"}</button>
          </div>
        </form>
      </section>
    </AppShell>
  );
}
