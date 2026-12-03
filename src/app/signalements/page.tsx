"use client";
import { useCallback, useEffect, useState } from "react";
import AppShell from "@/components/AppShell";
import LeaseChooser from "@/components/LeaseChooser";
import { useLeaseId, withBail, withLease } from "@/components/useLeaseId";
import { compressImage } from "@/components/compress-image";
import { PhotoPreviews, StatusBadge, errorOf, fmtDate, usePolling, type Status } from "@/components/IssueBits";
import { ISSUE_CATEGORIES } from "@/lib/issue-labels";

type Item = {
  id: string;
  leaseId: string;
  propertyLabel: string;
  unitLabel: string;
  tenantNames: string;
  category: keyof typeof ISSUE_CATEGORIES;
  title: string;
  status: Status;
  createdAt: string;
  unread: boolean;
};

export default function SignalementsPage() {
  const leaseId = useLeaseId();
  const [role, setRole] = useState<"OWNER" | "TENANT" | null>(null);
  const [multi, setMulti] = useState(false);
  const [items, setItems] = useState<Item[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [noLease, setNoLease] = useState(false);
  const [signed, setSigned] = useState(true);
  const [onlyOpen, setOnlyOpen] = useState(true);

  useEffect(() => {
    fetch("/api/me", { cache: "no-store" }).then(async (r) => {
      if (r.status === 401) return (window.location.href = "/login");
      const d = await r.json();
      if (d.needsOnboarding) return (window.location.href = "/bienvenue");
      setRole(d.role);
    });
  }, []);

  const load = useCallback(async () => {
    if (!role) return;
    try {
      const r = await fetch(role === "OWNER" ? "/api/issues" : withLease("/api/issues", leaseId), { cache: "no-store" });
      if (r.status === 409) return setMulti(true);
      if (r.status === 404) {
        setNoLease(true);
        return setItems([]);
      }
      if (!r.ok) return setFailed(true);
      setFailed(false);
      const d = await r.json();
      setSigned(d.leaseSigned !== false);
      setItems(d.issues);
    } catch {
      setFailed(true);
    }
  }, [role, leaseId]);
  useEffect(() => {
    load();
  }, [load]);
  usePolling(load);

  if (multi) return <LeaseChooser />;
  if (!role) return <main className="flex min-h-dvh items-center justify-center text-sm muted">Chargement…</main>;
  const shown = items && role === "OWNER" && onlyOpen ? items.filter((i) => i.status !== "RESOLU" || i.unread) : items;

  return (
    <AppShell title="Signalements" active="signalements" role={role}>
      {role === "TENANT" && noLease && <p className="notice notice-info">Aucun bail n&apos;est associé à votre compte.</p>}
      {role === "TENANT" && !noLease && !signed && <p className="notice notice-info">Vous pourrez signaler un problème une fois le bail signé par les deux parties.</p>}
      {role === "TENANT" && !noLease && signed && <NewIssue leaseId={leaseId} onCreated={load} />}
      {failed && !items && <p className="notice notice-warn">Impossible de charger les signalements. Réessayez.</p>}
      {role === "OWNER" && items && (
        <div className="flex gap-2">
          <button className={onlyOpen ? "btn-primary" : "btn"} onClick={() => setOnlyOpen(true)}>Ouverts</button>
          <button className={!onlyOpen ? "btn-primary" : "btn"} onClick={() => setOnlyOpen(false)}>Tous</button>
        </div>
      )}
      {!items && !failed && <p className="text-sm muted">Chargement…</p>}
      {shown && shown.length === 0 && <p className="notice notice-info">Aucun signalement{role === "OWNER" && onlyOpen ? " ouvert" : ""}.</p>}
      {shown && shown.length > 0 && (
        <ul className="flex flex-col gap-3">
          {shown.map((i) => (
            <li key={i.id} className="card">
              <a href={withBail(`/signalements/${encodeURIComponent(i.id)}`, leaseId)} className="flex flex-wrap items-start justify-between gap-2">
                <span className="min-w-0">
                  <span className="link block truncate">{i.title}</span>
                  <span className="block text-xs muted">
                    {ISSUE_CATEGORIES[i.category]} · {fmtDate(i.createdAt)}
                    {role === "OWNER" && (
                      <>
                        {" · "}
                        {i.propertyLabel}
                        {i.unitLabel ? ` (${i.unitLabel})` : ""}
                        {i.tenantNames ? ` · ${i.tenantNames}` : ""}
                      </>
                    )}
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  {i.unread && <span className="badge badge-wait">Nouveau message</span>}
                  <StatusBadge status={i.status} />
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </AppShell>
  );
}

function NewIssue({ leaseId, onCreated }: { leaseId: string | null; onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<keyof typeof ISSUE_CATEGORIES>("FUITE");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const pick = (list: FileList | null) => {
    if (!list) return;
    const next = [...files, ...Array.from(list)];
    setFiles(next.slice(0, 5));
    setErr(next.length > 5 ? "5 photos au maximum" : null);
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const fd = new FormData();
      fd.append("category", category);
      fd.append("title", title);
      fd.append("description", description);
      for (const f of files) fd.append("photos", await compressImage(f), f.name.replace(/\.\w+$/, "") + ".jpg");
      const r = await fetch(withLease("/api/issues", leaseId), { method: "POST", body: fd });
      if (!r.ok) return setErr(await errorOf(r));
      setTitle("");
      setDescription("");
      setFiles([]);
      setOpen(false);
      onCreated();
    } catch {
      setErr("Envoi impossible. Vérifiez votre connexion.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) return <button className="btn-primary self-start" onClick={() => setOpen(true)}>Signaler un problème</button>;
  return (
    <form onSubmit={submit} className="card flex flex-col gap-3">
      <h2 className="card-title">Signaler un problème</h2>
      <label className="field">
        <span>Type de problème</span>
        <select value={category} onChange={(e) => setCategory(e.target.value as keyof typeof ISSUE_CATEGORIES)}>
          {Object.entries(ISSUE_CATEGORIES).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Titre</span>
        <input value={title} maxLength={120} required onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="field">
        <span>Description</span>
        <textarea value={description} rows={4} maxLength={4000} required onChange={(e) => setDescription(e.target.value)} />
      </label>
      <div className="flex flex-col gap-2">
        <label className="btn self-start cursor-pointer">
          Ajouter des photos ({files.length}/5)
          <input type="file" accept="image/*" multiple hidden disabled={files.length >= 5} onChange={(e) => { pick(e.target.files); e.target.value = ""; }} />
        </label>
        <PhotoPreviews files={files} onRemove={(i) => setFiles(files.filter((_, j) => j !== i))} />
      </div>
      {err && <p className="notice notice-warn">{err}</p>}
      <div className="flex gap-2">
        <button className="btn-primary" disabled={busy}>{busy ? "Envoi…" : "Envoyer"}</button>
        <button type="button" className="btn" disabled={busy} onClick={() => setOpen(false)}>Annuler</button>
      </div>
    </form>
  );
}
