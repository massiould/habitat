"use client";
import { useEffect, useRef } from "react";
import { ISSUE_STATUS } from "@/lib/issue-labels";

export type Status = keyof typeof ISSUE_STATUS;

const TONE: Record<Status, string> = { OUVERT: "badge-wait", EN_COURS: "badge-neutral", RESOLU: "badge-ok" };

export function StatusBadge({ status }: { status: Status }) {
  return <span className={`badge ${TONE[status]}`}>{ISSUE_STATUS[status]}</span>;
}

export const fmtDate = (d: string) => new Date(d).toLocaleDateString("fr-FR", { dateStyle: "medium", timeZone: "Europe/Paris" });
export const fmtDateTime = (d: string) => new Date(d).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Paris" });

/** Rappelle `fn` toutes les `ms` tant que l'onglet est visible, et au retour sur l'onglet. */
export function usePolling(fn: () => void, ms = 15000) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const tick = () => document.visibilityState === "visible" && ref.current();
    const t = setInterval(tick, ms);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [ms]);
}

/** Miniatures avec retrait (formulaires). */
export function PhotoPreviews({ files, onRemove }: { files: File[]; onRemove: (i: number) => void }) {
  const urls = useRef<Map<File, string>>(new Map());
  useEffect(() => {
    const m = urls.current;
    return () => m.forEach((u) => URL.revokeObjectURL(u));
  }, []);
  const url = (f: File) => {
    let u = urls.current.get(f);
    if (!u) urls.current.set(f, (u = URL.createObjectURL(f)));
    return u;
  };
  if (!files.length) return null;
  return (
    <ul className="flex flex-wrap gap-2">
      {files.map((f, i) => (
        <li key={`${f.name}-${f.size}-${i}`} className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url(f)} alt="" className="h-16 w-16 rounded-md border object-cover" style={{ borderColor: "var(--line)" }} />
          <button type="button" onClick={() => onRemove(i)} aria-label="Retirer la photo" className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-white text-xs shadow border" style={{ borderColor: "var(--line)" }}>
            ×
          </button>
        </li>
      ))}
    </ul>
  );
}

export async function errorOf(r: Response): Promise<string> {
  try {
    return (await r.json()).error || "Une erreur est survenue";
  } catch {
    return "Une erreur est survenue";
  }
}
