"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ElementCard, GradePicker, TextIn } from "@/components/edl/Fields";
import PhotoBlock from "@/components/edl/PhotoBlock";
import SignStep from "@/components/edl/SignStep";
import { useSync } from "@/components/edl/useSync";
import LeaseChooser from "@/components/LeaseChooser";
import { useLeaseId, withBail, withLease } from "@/components/useLeaseId";
import { GRADES, type InventoryStructure } from "@/lib/inventory/template";

export type InvData = {
  id: string;
  locked: boolean;
  hasPdf: boolean;
  initials?: { OWNER: boolean; TENANT: boolean; TENANTS?: boolean[] };
  tenants?: { userId: string | null; name: string }[];
  structure: InventoryStructure;
  roomTitles: Record<string, string>;
  values: Record<string, string>;
  parties: { owner: string; tenant: string; ownerCity: string; tenantAddress: string };
  dwelling: { address: string; localisation: string; description: string };
  photos: { id: string; sectionKey: string; caption: string | null; takenAt: string }[];
  signatures: { role: "OWNER" | "TENANT"; userId: string | null; signerName: string; signedAt: string }[];
};

type Step = { key: string; title: string };

export default function EdlPage() {
  const leaseId = useLeaseId();
  const [data, setData] = useState<InvData | null>(null);
  const [multi, setMulti] = useState(false);
  const [step, setStep] = useState(0);
  const load = useCallback(async () => {
    const r = await fetch(withLease("/api/inventory", leaseId), { cache: "no-store" });
    if (r.status === 401) {
      window.location.href = "/login";
      return;
    }
    if (r.status === 409) return setMulti(true);
    setData(await r.json());
  }, [leaseId]);
  useEffect(() => {
    load();
    try {
      const s = Number(sessionStorage.getItem("habitat:edl-step") ?? 0);
      if (s) setStep(s);
    } catch {}
  }, [load]);
  useEffect(() => {
    try {
      sessionStorage.setItem("habitat:edl-step", String(step));
    } catch {}
    window.scrollTo(0, 0);
  }, [step]);

  const server = useMemo(() => data?.values ?? null, [data?.values]);
  const { values: v, set, pending, error, flush } = useSync(data?.id ?? null, server, !!data?.locked);

  if (multi) return <LeaseChooser />;
  if (!data) return <main className="p-4">Chargement…</main>;
  const s = data.structure;
  const locked = data.locked;
  const steps: Step[] = [
    { key: "ident", title: "Identification et parties" },
    { key: "meters", title: "Compteurs" },
    { key: "keys", title: "Clés et moyens d'accès" },
    ...s.rooms.map((r) => ({ key: `room:${r.key}`, title: data.roomTitles[r.key] })),
    { key: "furniture", title: "Inventaire du mobilier" },
    { key: "sign", title: "Observations et signatures" },
  ];
  const cur = steps[Math.min(step, steps.length - 1)];
  const photosOf = (k: string) => data.photos.filter((p) => p.sectionKey === k);

  return (
    <>
    <header className="sticky top-0 z-20" style={{ background: "var(--navy)" }}>
      <div className="mx-auto flex h-14 max-w-xl items-center justify-between gap-2 px-4">
        <a href={withBail("/admin", leaseId)} className="text-sm text-white/85 hover:text-white">← Tableau de bord</a>
        <span className={`badge ${locked ? "badge-neutral" : pending ? "badge-wait" : "badge-ok"}`}>
          {locked ? "Verrouillé" : pending ? `${pending} en attente` : "Enregistré"}
        </span>
      </div>
      <div className="h-1 w-full" style={{ background: "rgb(255 255 255 / 0.15)" }}>
        <div className="h-1 transition-all" style={{ width: `${((step + 1) / steps.length) * 100}%`, background: "var(--accent)" }} />
      </div>
    </header>
    <main className="mx-auto flex max-w-xl flex-col gap-4 px-4 pt-6 pb-32">
      {error && <p className="notice notice-warn">{error}</p>}
      {locked && (
        <div className="notice notice-ok flex flex-wrap items-center justify-between gap-2">
          <span>État des lieux d&apos;entrée signé.</span>
          {data.hasPdf && <a className="link" href={withLease("/api/inventory/download", leaseId)}>Télécharger le PDF</a>}
        </div>
      )}

      <div>
        <p className="eyebrow">
          État des lieux d&apos;entrée · étape {step + 1} / {steps.length}
        </p>
        <h1 className="mt-1 text-xl font-medium">{cur.title}</h1>
      </div>

      {cur.key.startsWith("room:") && (
        <p className="text-xs" style={{ color: "var(--muted)" }}>
          {GRADES.map((g) => `${g.code} = ${g.label}`).join(" · ")}
        </p>
      )}

      {cur.key === "ident" && (
        <div className="flex flex-col gap-3">
          <div className="card text-sm">
            <p className="font-medium">État des lieux d&apos;entrée</p>
            <p>{data.dwelling.address}</p>
            <p>{data.dwelling.localisation}</p>
            <p style={{ color: "var(--muted)" }}>{data.dwelling.description}</p>
          </div>
          <label className="field"><span>Date et heure</span>
            <input type="datetime-local" value={v["ident.datetime"] ?? ""} disabled={locked} onChange={(e) => set("ident.datetime", e.target.value)} />
          </label>
          <label className="field"><span>Chauffage</span><TextIn k="ident.heating" v={v} set={set} placeholder="ex. individuel électrique" disabled={locked} /></label>
          <div className="card flex flex-col gap-2 text-sm">
            <p className="font-medium">Bailleur — {data.parties.owner}</p>
            <TextIn k="parties.ownerContact" v={v} set={set} placeholder="Téléphone / email" disabled={locked} />
            <TextIn k="parties.ownerRep" v={v} set={set} placeholder="Représenté par (si quelqu'un d'autre est présent)" disabled={locked} />
          </div>
          <div className="card flex flex-col gap-2 text-sm">
            <p className="font-medium">Locataire — {data.parties.tenant}</p>
            <TextIn k="parties.tenantContact" v={v} set={set} placeholder="Téléphone / email" disabled={locked} />
            <TextIn k="parties.tenantRep" v={v} set={set} placeholder="Représenté par (le cas échéant)" disabled={locked} />
          </div>
        </div>
      )}

      {cur.key === "meters" && (
        <div className="flex flex-col gap-3">
          {s.meters.map((m, i) => (
            <div key={i} className="card flex flex-col gap-2">
              <p className="font-medium">{m}</p>
              <TextIn k={`meter.${i}.number`} v={v} set={set} placeholder="N° de compteur" disabled={locked} />
              <TextIn k={`meter.${i}.entree`} v={v} set={set} placeholder="Index à l'entrée" disabled={locked} />
            </div>
          ))}
          <PhotoBlock inventoryId={data.id} sectionKey="meters" title="Photos — Compteurs" locked={locked} photos={photosOf("meters")} onChange={load} />
        </div>
      )}

      {cur.key === "keys" && (
        <div className="flex flex-col gap-3">
          {s.keys.map((k, i) => (
            <div key={i} className="card flex flex-col gap-2">
              <p className="font-medium">{k}</p>
              <TextIn k={`key.${i}.entree`} v={v} set={set} placeholder="Nombre remis à l'entrée" disabled={locked} />
              <TextIn k={`key.${i}.obs`} v={v} set={set} placeholder="Observations" disabled={locked} />
            </div>
          ))}
        </div>
      )}

      {cur.key.startsWith("room:") &&
        (() => {
          const room = s.rooms.find((r) => `room:${r.key}` === cur.key)!;
          return (
            <div className="flex flex-col gap-3">
              <PhotoBlock inventoryId={data.id} sectionKey={room.key} title={`Photos — ${data.roomTitles[room.key]}`} locked={locked} photos={photosOf(room.key)} onChange={load} />
              {room.elements.map((el, i) => (
                <ElementCard key={i} title={el} prefix={`room.${room.key}.${i}`} v={v} set={set} disabled={locked} />
              ))}
              <ElementCard title="" extra prefix={`room.${room.key}.extra`} v={v} set={set} disabled={locked} />
            </div>
          );
        })()}

      {cur.key === "furniture" && (
        <div className="flex flex-col gap-3">
          <PhotoBlock inventoryId={data.id} sectionKey="furniture" title="Photos — Mobilier et équipements" locked={locked} photos={photosOf("furniture")} onChange={load} />
          {s.furniture.map((f, i) => (
            <div key={f.key} className="card flex flex-col gap-2">
              {(i === 0 || s.furniture[i - 1].room !== f.room) && (
                <p className="text-xs uppercase tracking-wide" style={{ color: "var(--muted)" }}>{f.room}</p>
              )}
              <p className="font-medium">
                {f.label} {f.mandatory && <span title="Obligatoire (décret 2015-981)">★</span>}
              </p>
              <div className="flex gap-2">
                <input
                  className="w-20 rounded-lg border bg-white px-3 py-2 text-base"
                  style={{ borderColor: "var(--line)" }}
                  inputMode="numeric"
                  placeholder="Qté"
                  value={v[`furn.${f.key}.qty`] ?? ""}
                  disabled={locked}
                  onChange={(e) => set(`furn.${f.key}.qty`, e.target.value)}
                />
                <div className="flex-1">
                  <GradePicker value={v[`furn.${f.key}.entree`]} onChange={(x) => set(`furn.${f.key}.entree`, x)} disabled={locked} />
                </div>
              </div>
              <TextIn k={`furn.${f.key}.obs`} v={v} set={set} placeholder="Observations" disabled={locked} />
            </div>
          ))}
        </div>
      )}

      {cur.key === "sign" && (
        <div className="flex flex-col gap-3">
          <label className="field"><span>Observations générales</span><TextIn area k="general.obs" v={v} set={set} disabled={locked} /></label>
          <SignStep data={data} values={v} set={set} pending={pending} flush={flush} reload={load} />
        </div>
      )}

      <nav className="fixed inset-x-0 bottom-0 border-t bg-white/95 p-3 backdrop-blur" style={{ borderColor: "var(--line)", boxShadow: "0 -4px 16px rgb(16 24 40 / 0.06)" }}>
        <div className="mx-auto flex max-w-xl items-center gap-2">
          <button className="btn flex-1" disabled={step === 0} onClick={() => setStep(step - 1)}>← Précédent</button>
          <label className="relative flex h-[50px] w-16 items-center justify-center rounded-md border bg-white text-sm font-medium" style={{ borderColor: "var(--line-strong)" }}>
            {step + 1}/{steps.length}
            <select className="absolute inset-0 opacity-0" value={step} onChange={(e) => setStep(Number(e.target.value))} aria-label="Aller à l'étape">
              {steps.map((x, i) => <option key={x.key} value={i}>{i + 1}. {x.title}</option>)}
            </select>
          </label>
          <button className="btn-primary flex-1" disabled={step >= steps.length - 1} onClick={() => setStep(step + 1)}>Suivant →</button>
        </div>
      </nav>
    </main>
    </>
  );
}
