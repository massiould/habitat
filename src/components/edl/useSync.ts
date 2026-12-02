"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { clearDraftKeys, loadDraft, mergeValues, saveDraft } from "@/lib/inventory/draft";
import { useLeaseId, withLease } from "@/components/useLeaseId";

type Values = Record<string, string>;

/** Saisie avec sauvegarde locale immédiate et envoi groupé au serveur (800 ms). */
export function useSync(inventoryId: string | null, server: Values | null, locked: boolean) {
  const leaseId = useLeaseId();
  const [values, setValues] = useState<Values>({});
  const [pending, setPending] = useState(0);
  const [error, setError] = useState("");
  const queue = useRef<Values>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inflight = useRef(false);

  useEffect(() => {
    if (!inventoryId || !server) return;
    const draft = locked ? {} : loadDraft(inventoryId);
    queue.current = { ...draft };
    setPending(Object.keys(draft).length);
    setValues(mergeValues(server, draft));
  }, [inventoryId, server, locked]);

  const flush = useCallback(async () => {
    if (!inventoryId || inflight.current) return;
    const batch = { ...queue.current };
    if (!Object.keys(batch).length) return;
    inflight.current = true;
    try {
      const r = await fetch(withLease("/api/inventory/values", leaseId), { method: "PATCH", body: JSON.stringify({ changes: batch }) });
      if (r.ok) {
        for (const [k, v] of Object.entries(batch)) if (queue.current[k] === v) delete queue.current[k];
        clearDraftKeys(inventoryId, batch);
        setError("");
      } else {
        const d = await r.json().catch(() => ({}));
        setError(d.error ?? `Erreur ${r.status}`);
        if (r.status === 400 || r.status === 409) {
          // donnée refusée : inutile de réessayer
          for (const k of Object.keys(batch)) delete queue.current[k];
          clearDraftKeys(inventoryId, batch);
        }
      }
    } catch {
      setError("Hors connexion — les saisies sont gardées sur le téléphone");
    } finally {
      inflight.current = false;
      setPending(Object.keys(queue.current).length);
      if (Object.keys(queue.current).length) {
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(flush, 4000);
      }
    }
  }, [inventoryId, leaseId]);

  const set = useCallback(
    (key: string, value: string) => {
      if (!inventoryId || locked) return;
      setValues((v) => ({ ...v, [key]: value }));
      queue.current[key] = value;
      saveDraft(inventoryId, { [key]: value });
      setPending(Object.keys(queue.current).length);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, 800);
    },
    [inventoryId, locked, flush],
  );

  useEffect(() => {
    const on = () => flush();
    window.addEventListener("online", on);
    const t = setTimeout(flush, 500);
    return () => {
      window.removeEventListener("online", on);
      clearTimeout(t);
    };
  }, [flush]);

  return { values, set, pending, error, flush };
}
