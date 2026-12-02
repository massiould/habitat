"use client";
import { useCallback, useEffect, useState } from "react";
import AppShell from "@/components/AppShell";
import LeaseChooser from "@/components/LeaseChooser";
import { useLeaseId, withLease } from "@/components/useLeaseId";
import SignaturePad from "@/components/SignaturePad";
import { GRADES, type InventoryStructure } from "@/lib/inventory/template";
import { tenantSignature } from "@/lib/tenant-signature";

type View = {
  role: "OWNER" | "TENANT";
  locked: boolean;
  hasPdf: boolean;
  structure: InventoryStructure;
  roomTitles: Record<string, string>;
  values: Record<string, string>;
  parties: { owner: string; tenant: string };
  dwelling: { address: string; localisation: string; description: string; hotWater: string };
  photos: { id: string; sectionKey: string; caption: string | null; takenAt: string }[];
  signatures: { role: "OWNER" | "TENANT"; userId: string | null; signerName: string; signedAt: string }[];
  me: string;
  tenants: { userId: string | null; name: string }[];
  myInitials: boolean;
  initials: { OWNER: boolean; TENANT: boolean };
};

const GRADE_LABEL = Object.fromEntries(GRADES.map((g) => [g.code, g.label]));
const fmt = (d: string) => new Date(d).toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short" });
const bare = (n: string) => n.replace(/^(Madame|Monsieur)\s+/, "");

function Grade({ code }: { code?: string }) {
  if (!code) return <span className="muted">—</span>;
  const tone = code === "M" ? "badge-wait" : code === "U" ? "badge-neutral" : "badge-ok";
  return <span className={`badge ${tone}`}>{code} · {GRADE_LABEL[code]}</span>;
}

function Photos({ photos }: { photos: View["photos"] }) {
  if (!photos.length) return <p className="text-sm muted">Aucune photo.</p>;
  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
      {photos.map((p) => (
        <a key={p.id} href={`/api/photos/${p.id}`} target="_blank" rel="noreferrer" className="block">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/photos/${p.id}`} alt="" loading="lazy" className="aspect-square w-full rounded-md border object-cover" style={{ borderColor: "var(--line)" }} />
        </a>
      ))}
    </div>
  );
}

function Rows({ rows }: { rows: { label: string; nature?: string; grade?: string; obs?: string }[] }) {
  return (
    <ul className="flex flex-col divide-y text-sm" style={{ borderColor: "var(--line)" }}>
      {rows.map((r, i) => (
        <li key={i} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 py-2" style={{ borderColor: "var(--line)" }}>
          <span className="min-w-0 flex-1">
            <span className="font-medium">{r.label}</span>
            {r.nature && <span className="muted"> · {r.nature}</span>}
            {r.obs && <span className="block text-[13px] muted">{r.obs}</span>}
          </span>
          <Grade code={r.grade} />
        </li>
      ))}
    </ul>
  );
}

export default function EtatDesLieuxPage() {
  const leaseId = useLeaseId();
  const [d, setD] = useState<View | null>(null);
  const [multi, setMulti] = useState(false);
  const [name, setName] = useState("");
  const [mention, setMention] = useState("");
  const [png, setPng] = useState<string | null>(null);
  const [initialsPng, setInitialsPng] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    const r = await fetch(withLease("/api/inventory/view", leaseId), { cache: "no-store" });
    if (r.status === 401) return (window.location.href = "/login");
    if (r.status === 403) return (window.location.href = "/bienvenue");
    if (r.status === 409) return setMulti(true);
    const v: View = await r.json();
    setD(v);
    setName((n) => n || bare(v.role === "TENANT" ? v.parties.tenant : v.parties.owner));
  }, [leaseId]);

  useEffect(() => {
    load();
  }, [load]);

  async function sign() {
    setBusy(true);
    setErr("");
    setMsg("");
    const r = await fetch(withLease("/api/inventory/tenant-sign", leaseId), { method: "POST", body: JSON.stringify({ signerName: name, mention, imagePng: png, initialsPng }) });
    const res = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setErr(res.error ?? "Erreur");
    const coloc = (d?.tenants.length ?? 0) > 1;
    setMsg(
      res.pdfError ??
        res.emailError ??
        (res.finalized
          ? `Merci ! L'état des lieux est signé par ${coloc ? "toutes les parties" : "les deux parties"}. Le PDF vous a été envoyé par email et reste téléchargeable ici.`
          : res.waitingInitials
            ? `Votre signature est enregistrée. Le PDF sera créé et envoyé dès que ${coloc ? "chaque partie" : "le bailleur"} aura ajouté ses initiales.`
            : "Votre signature est enregistrée."),
    );
    await load();
  }

  if (multi) return <LeaseChooser />;
  if (!d) return <main className="flex min-h-dvh items-center justify-center text-sm muted">Chargement…</main>;
  const v = d.values;
  const s = d.structure;
  const photosOf = (k: string) => d.photos.filter((p) => p.sectionKey === k);
  const ownerSig = d.signatures.find((x) => x.role === "OWNER");
  const single = d.tenants.length <= 1;
  // la signature du locataire connecté (colocation : chacun signe pour lui-même)
  const tenantSig = d.role === "TENANT" ? tenantSignature(d.signatures, d.me, single) : undefined;
  const tenantRows = (single ? [{ userId: d.tenants[0]?.userId ?? null, name: "Locataire" }] : d.tenants).map((t) => ({
    label: t.name,
    sig: tenantSignature(d.signatures, t.userId, single),
  }));
  const dt = v["ident.datetime"] ? new Date(v["ident.datetime"]).toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short" }) : "—";

  return (
    <AppShell title="État des lieux d'entrée" active={d.role === "OWNER" ? "edl" : "relire"} role={d.role}>
      <div className="-mt-1 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm muted">{d.dwelling.address}</p>
        {d.locked ? <span className="badge badge-ok">{single ? "Signé par les deux parties" : "Signé par toutes les parties"}</span> : <span className="badge badge-wait">En attente de signature</span>}
      </div>

      {d.locked ? (
        <section className="card flex flex-col gap-3">
          <p className="notice notice-ok">L&apos;état des lieux est signé par {single ? "les deux parties" : "toutes les parties"}. Il vous a été envoyé par email.</p>
          {d.hasPdf && <a className="btn-primary self-start" href={withLease("/api/inventory/download", leaseId)}>Télécharger l&apos;état des lieux (PDF)</a>}
        </section>
      ) : (
        d.role === "TENANT" && (
          <p className="notice notice-info">
            Relisez l&apos;état des lieux ci-dessous (photos comprises), puis signez en bas de page. Vous pouvez demander à le compléter dans les 10 jours
            suivant l&apos;entrée.
          </p>
        )
      )}

      <section className="card flex flex-col gap-3">
        <h2 className="card-title">Identification</h2>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          <div><dt className="muted">Date et heure</dt><dd>{dt}</dd></div>
          <div><dt className="muted">Logement</dt><dd>{d.dwelling.localisation}</dd></div>
          <div><dt className="muted">Bailleur</dt><dd>{d.parties.owner}{v["parties.ownerRep"] ? `, représentée par ${v["parties.ownerRep"]}` : ""}</dd></div>
          <div><dt className="muted">Locataire</dt><dd>{d.parties.tenant}</dd></div>
          <div><dt className="muted">Chauffage / eau chaude</dt><dd>{v["ident.heating"] || "—"} / {d.dwelling.hotWater}</dd></div>
        </dl>
      </section>

      <section className="card flex flex-col gap-3">
        <h2 className="card-title">Compteurs</h2>
        <ul className="flex flex-col divide-y text-sm" style={{ borderColor: "var(--line)" }}>
          {s.meters.map((m, i) => (
            <li key={i} className="flex justify-between gap-3 py-2" style={{ borderColor: "var(--line)" }}>
              <span>{m}{v[`meter.${i}.number`] ? <span className="muted"> · n° {v[`meter.${i}.number`]}</span> : null}</span>
              <span className="font-medium">{v[`meter.${i}.entree`] || "—"}</span>
            </li>
          ))}
        </ul>
        <Photos photos={photosOf("meters")} />
      </section>

      <section className="card flex flex-col gap-3">
        <h2 className="card-title">Clés et moyens d&apos;accès</h2>
        <ul className="flex flex-col divide-y text-sm" style={{ borderColor: "var(--line)" }}>
          {s.keys.map((k, i) => (
            <li key={i} className="flex justify-between gap-3 py-2" style={{ borderColor: "var(--line)" }}>
              <span>{k}{v[`key.${i}.obs`] ? <span className="block text-[13px] muted">{v[`key.${i}.obs`]}</span> : null}</span>
              <span className="font-medium">{v[`key.${i}.entree`] || "—"}</span>
            </li>
          ))}
        </ul>
      </section>

      {s.rooms.map((room) => {
        const rows = room.elements.map((el, i) => ({ label: el, nature: v[`room.${room.key}.${i}.nature`], grade: v[`room.${room.key}.${i}.entree`], obs: v[`room.${room.key}.${i}.obs`] }));
        if (v[`room.${room.key}.extra.label`])
          rows.push({ label: v[`room.${room.key}.extra.label`], nature: v[`room.${room.key}.extra.nature`], grade: v[`room.${room.key}.extra.entree`], obs: v[`room.${room.key}.extra.obs`] });
        return (
          <section key={room.key} className="card flex flex-col gap-3">
            <h2 className="card-title">{d.roomTitles[room.key]}</h2>
            <Photos photos={photosOf(room.key)} />
            <Rows rows={rows} />
          </section>
        );
      })}

      <section className="card flex flex-col gap-3">
        <h2 className="card-title">Inventaire du mobilier et des équipements</h2>
        <Rows
          rows={s.furniture.map((f) => ({
            label: `${f.room} — ${f.label}${v[`furn.${f.key}.qty`] ? ` (×${v[`furn.${f.key}.qty`]})` : ""}`,
            grade: v[`furn.${f.key}.entree`],
            obs: v[`furn.${f.key}.obs`],
          }))}
        />
        <Photos photos={photosOf("furniture")} />
      </section>

      <section className="card flex flex-col gap-2">
        <h2 className="card-title">Observations générales</h2>
        <p className="whitespace-pre-wrap text-sm">{v["general.obs"] || "—"}</p>
      </section>

      <section className="card flex flex-col gap-4">
        <h2 className="card-title">Signatures</h2>
        <div className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
          <div className="rounded-md border px-3 py-2" style={{ borderColor: "var(--line)" }}>
            <p className="font-medium">Bailleur</p>
            <p className="muted">{ownerSig ? `Signé par ${ownerSig.signerName} le ${fmt(ownerSig.signedAt)}` : "Pas encore signé"}</p>
          </div>
          {tenantRows.map((t, i) => (
            <div key={i} className="rounded-md border px-3 py-2" style={{ borderColor: "var(--line)" }}>
              <p className="font-medium">{t.label}</p>
              <p className="muted">{t.sig ? `Signé par ${t.sig.signerName} le ${fmt(t.sig.signedAt)}` : "Pas encore signé"}</p>
            </div>
          ))}
        </div>

        {!d.locked && d.role === "TENANT" && (
          <>
            {tenantSig && (
              <p className="notice notice-ok">
                Vous avez signé le {fmt(tenantSig.signedAt)}.{" "}
                {!ownerSig
                  ? "En attente de la signature du bailleur."
                  : tenantRows.some((t) => !t.sig)
                    ? "En attente de la signature des autres locataires."
                    : !d.initials.OWNER
                      ? "Le PDF sera créé dès que le bailleur aura ajouté ses initiales."
                      : !d.initials.TENANT
                        ? "Le PDF sera créé dès que chaque locataire aura ajouté ses initiales."
                        : ""}
              </p>
            )}
            {!tenantSig && (
              <div className="flex flex-col gap-4">
                <p className="text-sm">
                  En signant, vous certifiez l&apos;exactitude de cet état des lieux et de l&apos;inventaire, photos comprises.
                </p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="field">
                    <span>Votre nom et prénom</span>
                    <input value={name} onChange={(e) => setName(e.target.value)} />
                  </label>
                  <label className="field">
                    <span>Recopiez « Certifié exact »</span>
                    <input value={mention} onChange={(e) => setMention(e.target.value)} placeholder="Certifié exact" />
                  </label>
                </div>
                <SignaturePad onChange={setPng} />
                {!d.myInitials && (
                  <div className="flex flex-col gap-2">
                    <p className="text-sm font-medium">Vos initiales <span className="font-normal muted">(en bas de chaque page)</span></p>
                    <SignaturePad size="initials" hint="Initiales" onChange={setInitialsPng} />
                  </div>
                )}
                {err && <p className="notice notice-warn">{err}</p>}
                <button className="btn-primary" disabled={busy || !png || !mention || !name || (!d.myInitials && !initialsPng)} onClick={sign}>
                  {busy ? "Signature en cours…" : "Signer l'état des lieux"}
                </button>
              </div>
            )}
          </>
        )}
        {msg && <p className="notice notice-info">{msg}</p>}
      </section>
    </AppShell>
  );
}
