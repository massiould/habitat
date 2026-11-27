"use client";
import { GRADES } from "@/lib/inventory/template";

type SetFn = (key: string, value: string) => void;

export function GradePicker({ value, onChange, disabled }: { value?: string; onChange: (v: string) => void; disabled?: boolean }) {
  return (
    <div className="grid grid-cols-4 gap-1.5">
      {GRADES.map((g) => {
        const on = value === g.code;
        return (
          <button
            key={g.code}
            type="button"
            disabled={disabled}
            onClick={() => onChange(on ? "" : g.code)}
            className="min-h-11 rounded-[10px] border text-base font-semibold transition disabled:opacity-60"
            style={on ? { background: "var(--accent)", borderColor: "var(--accent)", color: "#fff" } : { background: "#fff", borderColor: "var(--line-strong)" }}
            title={g.label}
          >
            {g.code}
          </button>
        );
      })}
    </div>
  );
}

export function TextIn({ k, v, set, placeholder, disabled, area }: { k: string; v: Record<string, string>; set: SetFn; placeholder?: string; disabled?: boolean; area?: boolean }) {
  const cls = "w-full rounded-[10px] border bg-white px-3 py-2.5 text-base outline-none focus:border-[var(--accent)]";
  return area ? (
    <textarea className={cls} style={{ borderColor: "var(--line-strong)" }} rows={3} value={v[k] ?? ""} placeholder={placeholder} disabled={disabled} onChange={(e) => set(k, e.target.value)} />
  ) : (
    <input className={cls} style={{ borderColor: "var(--line-strong)" }} value={v[k] ?? ""} placeholder={placeholder} disabled={disabled} onChange={(e) => set(k, e.target.value)} />
  );
}

export function ElementCard({ title, prefix, v, set, disabled, extra }: { title: string; prefix: string; v: Record<string, string>; set: SetFn; disabled?: boolean; extra?: boolean }) {
  return (
    <div className="card flex flex-col gap-2">
      {extra ? (
        <TextIn k={`${prefix}.label`} v={v} set={set} placeholder="Autre élément (nom)" disabled={disabled} />
      ) : (
        <p className="font-semibold">{title}</p>
      )}
      <TextIn k={`${prefix}.nature`} v={v} set={set} placeholder="Nature / matériau / couleur" disabled={disabled} />
      <GradePicker value={v[`${prefix}.entree`]} onChange={(x) => set(`${prefix}.entree`, x)} disabled={disabled} />
      <TextIn k={`${prefix}.obs`} v={v} set={set} placeholder="Observations" disabled={disabled} />
    </div>
  );
}
