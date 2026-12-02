"use client";
import { useState } from "react";
import { slugKey, type InventoryStructure, type Room } from "@/lib/inventory/template";

type RoomDraft = { key: string; title: string; elements: string };
type Props =
  | { mode: "full"; initial: InventoryStructure; onSave: (structure: InventoryStructure) => Promise<boolean> }
  | { mode: "rooms"; initial: Room[]; onSave: (rooms: Room[]) => Promise<boolean> };

const lines = (t: string) => t.split("\n").map((l) => l.trim()).filter(Boolean);
const move = <T,>(a: T[], i: number, d: number): T[] => {
  const j = i + d;
  if (j < 0 || j >= a.length) return a;
  const out = [...a];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
};

/** Édite la structure d'état des lieux d'un bien (pièces, compteurs, clés, mobilier) ou seulement les pièces d'une chambre. */
export default function InventoryTemplateEditor(props: Props) {
  const full = props.mode === "full" ? props.initial : null;
  const startRooms = props.mode === "full" ? props.initial.rooms : props.initial;
  const [rooms, setRooms] = useState<RoomDraft[]>(startRooms.map((r) => ({ key: r.key, title: r.title, elements: r.elements.join("\n") })));
  const [meters, setMeters] = useState((full?.meters ?? []).join("\n"));
  const [keys, setKeys] = useState((full?.keys ?? []).join("\n"));
  const [furniture, setFurniture] = useState((full?.furniture ?? []).map((f) => `${f.room} ; ${f.label}`).join("\n"));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const patchRoom = (i: number, p: Partial<RoomDraft>) => setRooms((rs) => rs.map((r, j) => (j === i ? { ...r, ...p } : r)));

  async function save() {
    setError("");
    const taken = new Set(rooms.map((r) => r.key).filter(Boolean));
    const outRooms: Room[] = rooms.map((r) => ({ key: r.key || slugKey(r.title, taken), title: r.title.trim(), elements: lines(r.elements) }));
    setBusy(true);
    try {
      const syncRooms = () => setRooms(outRooms.map((r) => ({ key: r.key, title: r.title, elements: r.elements.join("\n") })));
      if (props.mode === "rooms") {
        if (await props.onSave(outRooms)) syncRooms();
        return;
      }
      const furnitureKeys = new Set<string>();
      const known = new Map((full?.furniture ?? []).map((f) => [`${f.room} ; ${f.label}`, f.key]));
      const out = [];
      for (const l of lines(furniture)) {
        const [room, ...rest] = l.split(";");
        const label = rest.join(";").trim();
        if (!rest.length || !room.trim() || !label) return setError(`Mobilier : « ${l} » doit suivre le format « pièce ; libellé ».`);
        const prev = known.get(`${room.trim()} ; ${label}`);
        const key = prev && !furnitureKeys.has(prev) ? prev : slugKey(label, furnitureKeys);
        furnitureKeys.add(key);
        out.push({ key, room: room.trim(), label, mandatory: true });
      }
      if (await props.onSave({ meters: lines(meters), keys: lines(keys), rooms: outRooms, furniture: out })) syncRooms();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {error && <p className="notice notice-warn" role="alert">{error}</p>}
      {props.mode === "full" && (
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="field">
            <span>Compteurs (un par ligne)</span>
            <textarea rows={5} value={meters} onChange={(e) => setMeters(e.target.value)} />
          </label>
          <label className="field">
            <span>Clés et badges remis (un par ligne)</span>
            <textarea rows={5} value={keys} onChange={(e) => setKeys(e.target.value)} />
          </label>
        </div>
      )}
      <div className="flex flex-col gap-3">
        {rooms.map((r, i) => (
          <div key={i} className="flex flex-col gap-3 rounded-md border p-3" style={{ borderColor: "var(--line)" }}>
            <label className="field">
              <span>Titre de la pièce</span>
              <input value={r.title} maxLength={120} onChange={(e) => patchRoom(i, { title: e.target.value })} />
            </label>
            <label className="field">
              <span>Éléments à contrôler (un par ligne)</span>
              <textarea rows={6} value={r.elements} onChange={(e) => patchRoom(i, { elements: e.target.value })} />
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn" aria-label="Monter la pièce" disabled={i === 0} onClick={() => setRooms((rs) => move(rs, i, -1))}>↑</button>
              <button type="button" className="btn" aria-label="Descendre la pièce" disabled={i === rooms.length - 1} onClick={() => setRooms((rs) => move(rs, i, 1))}>↓</button>
              <button type="button" className="btn" onClick={() => setRooms((rs) => rs.filter((_, j) => j !== i))}>Supprimer</button>
            </div>
          </div>
        ))}
        <button type="button" className="btn self-start" disabled={rooms.length >= 30} onClick={() => setRooms((rs) => [...rs, { key: "", title: "", elements: "Porte\nSol\nMurs\nPlafond" }])}>
          Ajouter une pièce
        </button>
      </div>
      {props.mode === "full" && (
        <label className="field">
          <span>Mobilier (une ligne par élément : « pièce ; libellé »)</span>
          <textarea rows={8} value={furniture} onChange={(e) => setFurniture(e.target.value)} />
        </label>
      )}
      <button type="button" className="btn-primary self-start" disabled={busy} onClick={save}>Enregistrer</button>
    </div>
  );
}
