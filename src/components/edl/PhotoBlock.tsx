"use client";
import { useEffect, useRef, useState } from "react";
import imageCompression from "browser-image-compression";
import { sharedQueue, watchQueue, type QueueItem } from "@/components/PhotoQueue";
import { COMPRESS_OPTIONS } from "@/lib/inventory/photos";
import { useLeaseId, withLease } from "@/components/useLeaseId";

type ServerPhoto = { id: string; sectionKey: string; caption: string | null };

export function usePendingPhotos(onUploaded?: () => void) {
  const [items, setItems] = useState<QueueItem[]>([]);
  useEffect(() => {
    const q = sharedQueue();
    let prev = -1;
    const refresh = async () => {
      const list = await q.items();
      setItems(list);
      if (prev > list.length) onUploaded?.();
      prev = list.length;
    };
    refresh();
    return watchQueue(q, refresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return items;
}

export default function PhotoBlock({
  inventoryId,
  sectionKey,
  title,
  locked,
  photos,
  onChange,
}: {
  inventoryId: string;
  sectionKey: string;
  title: string;
  locked: boolean;
  photos: ServerPhoto[];
  onChange: () => void;
}) {
  const leaseId = useLeaseId();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(0);
  const [err, setErr] = useState("");
  const queued = usePendingPhotos(onChange).filter((p) => p.sectionKey === sectionKey);
  const pending = queued.filter((p) => !p.error);
  const failed = queued.filter((p) => p.error);
  const [urls, setUrls] = useState<Record<string, string>>({});

  useEffect(() => {
    const next: Record<string, string> = {};
    pending.forEach((p) => (next[p.localId] = URL.createObjectURL(p.blob)));
    setUrls(next);
    return () => Object.values(next).forEach(URL.revokeObjectURL);
  }, [pending.map((p) => p.localId).join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    setErr("");
    for (const file of Array.from(files)) {
      setBusy((b) => b + 1);
      try {
        const blob = await imageCompression(file, { ...COMPRESS_OPTIONS });
        await sharedQueue().enqueue({
          localId: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          inventoryId,
          leaseId,
          sectionKey,
          phase: "ENTREE",
          blob,
          takenAt: new Date().toISOString(),
        });
        sharedQueue().process();
      } catch {
        setErr("Impossible de lire cette photo. Réessayez.");
      } finally {
        setBusy((b) => b - 1);
      }
    }
    if (input.current) input.current.value = "";
  }

  async function remove(id: string) {
    if (!confirm("Supprimer cette photo ?")) return;
    await fetch(withLease("/api/photos", leaseId), { method: "DELETE", body: JSON.stringify({ id }) });
    onChange();
  }

  return (
    <div className="card flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <p className="font-medium">{title}</p>
        <span className="text-xs" style={{ color: "var(--muted)" }}>
          {photos.length} envoyée(s){pending.length ? ` · ${pending.length} en attente` : ""}
        </span>
      </div>
      {(photos.length > 0 || pending.length > 0) && (
        <div className="grid grid-cols-3 gap-2">
          {photos.map((p) => (
            <div key={p.id} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/photos/${p.id}`} alt="" className="aspect-square w-full rounded-lg object-cover" loading="lazy" />
              {!locked && (
                <button onClick={() => remove(p.id)} className="absolute right-1 top-1 rounded-full bg-black/60 px-2 text-sm text-white" aria-label="Supprimer">
                  ✕
                </button>
              )}
            </div>
          ))}
          {pending.map((p) => (
            <div key={p.localId} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {urls[p.localId] && <img src={urls[p.localId]} alt="" className="aspect-square w-full rounded-lg object-cover opacity-60" />}
              <span className="absolute bottom-1 left-1 rounded bg-amber-500 px-1 text-xs text-white">en attente</span>
            </div>
          ))}
        </div>
      )}
      {!locked && (
        <>
          <input ref={input} type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={(e) => onFiles(e.target.files)} />
          <button type="button" className="btn" onClick={() => input.current?.click()} disabled={busy > 0}>
            {busy > 0 ? "Préparation…" : "📷 Prendre une photo"}
          </button>
        </>
      )}
      {failed.map((p) => (
        <div key={p.localId} className="flex items-center justify-between gap-2 rounded-lg bg-red-50 p-2 text-sm text-red-800">
          <span>Photo non envoyée : {p.error}</span>
          <button className="underline" onClick={() => sharedQueue().remove(p.localId)}>Retirer</button>
        </div>
      ))}
      {err && <p className="text-sm text-red-700">{err}</p>}
    </div>
  );
}
