"use client";
import { useCallback, useEffect, useState } from "react";
import { useLeaseId, withLease } from "./useLeaseId";
import { daysInMonth, euros, periodLabel, prorata, receiptLabel, span, toCents } from "@/lib/receipt/amounts";

type Receipt = {
  id: string;
  period: string;
  firstDay: number | null;
  lastDay: number | null;
  rentCents: number;
  chargesCents: number;
  paidOn: string;
  issuedAt: string;
  emailedTo?: string | null;
  emailedAt: string | null;
};
type Data = { leaseSigned: boolean; defaults?: { rentCents: number | null; chargesCents: number | null }; receipts: Receipt[] };

const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" }); // AAAA-MM-JJ
const fmtDay = (d: string) => new Date(d).toLocaleDateString("fr-FR", { dateStyle: "long", timeZone: "Europe/Paris" });
const centsInput = (c: number | null | undefined) => (c == null ? "" : (c / 100).toFixed(2).replace(".", ",").replace(/,00$/, ""));

/** Quittances de loyer : le bailleur déclare le virement reçu (et envoie la quittance), les deux parties téléchargent. */
export default function ReceiptsPanel({ role, onMulti }: { role: "OWNER" | "TENANT"; onMulti?: () => void }) {
  const leaseId = useLeaseId();
  const [data, setData] = useState<Data | null>(null);
  const load = useCallback(async () => {
    const r = await fetch(withLease("/api/receipts", leaseId), { cache: "no-store" });
    if (r.status === 409) return onMulti?.();
    if (r.ok) setData(await r.json());
  }, [leaseId, onMulti]);
  useEffect(() => {
    load();
  }, [load]);

  if (!data) return <section className="card text-sm muted">Chargement des quittances…</section>;
  const issued = new Set(data.receipts.map((r) => r.period));

  return (
    <section className="card flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="card-title">Loyers et quittances</h2>
        {data.receipts.length > 0 && <span className="badge badge-neutral">{data.receipts.length} émise{data.receipts.length > 1 ? "s" : ""}</span>}
      </div>
      {role === "OWNER" &&
        (data.leaseSigned ? (
          <IssueForm defaults={data.defaults} issued={issued} onIssued={load} />
        ) : (
          <p className="notice notice-info">Les quittances pourront être émises une fois le bail signé par les deux parties.</p>
        ))}
      <ReceiptList receipts={data.receipts} role={role} />
    </section>
  );
}

const lastOfMonth = (ym: string) => `${ym}-${String(daysInMonth(ym)).padStart(2, "0")}`;

function IssueForm({ defaults, issued, onIssued }: { defaults: Data["defaults"]; issued: Set<string>; onIssued: () => void }) {
  const leaseId = useLeaseId();
  const [mode, setMode] = useState<"month" | "partial">("month");
  const [month, setMonth] = useState(() => today().slice(0, 7));
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(() => lastOfMonth(today().slice(0, 7)));
  const [paidOn, setPaidOn] = useState(today);
  const [rent, setRent] = useState(centsInput(defaults?.rentCents));
  const [charges, setCharges] = useState(centsInput(defaults?.chargesCents));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "warn"; text: string } | null>(null);

  // période partielle : du « from » au « to », dans le même mois
  const period = mode === "month" ? month : from.slice(0, 7);
  const firstDay = mode === "partial" ? Number(from.slice(8, 10)) : undefined;
  const lastDay = mode === "partial" ? Number(to.slice(8, 10)) : undefined;
  const spanOk = mode === "month" || (!!from && !!to && to.slice(0, 7) === period && to >= from);
  const sp = period ? span(period, { firstDay, lastDay }) : null;

  // montants du bail, recalculés au prorata quand la période change (toujours modifiables à la main)
  useEffect(() => {
    if (!sp || !spanOk) return;
    const calc = (c: number | null | undefined) => (c == null ? "" : centsInput(prorata(c, sp.days, sp.total)));
    setRent(calc(defaults?.rentCents));
    setCharges(calc(defaults?.chargesCents));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period, firstDay, lastDay, spanOk]);

  function changeFrom(v: string) {
    setFrom(v);
    // la fin reste dans le même mois que le début
    if (v && (to.slice(0, 7) !== v.slice(0, 7) || to < v)) setTo(lastOfMonth(v.slice(0, 7)));
  }

  const total = (toCents(rent) ?? 0) + (toCents(charges) ?? 0);
  const already = !!period && issued.has(period);
  const valid = !!period && spanOk && !!paidOn && toCents(rent) !== null && toCents(charges) !== null && total > 0;
  const label = period && spanOk ? receiptLabel(period, { firstDay, lastDay }) : "";

  async function submit() {
    if (!confirm(`Confirmer la réception du virement de ${euros(total)} pour ${label} ?\n\nLa quittance sera créée et envoyée par email au locataire.`)) return;
    setBusy(true);
    setMsg(null);
    const r = await fetch(withLease("/api/receipts", leaseId), { method: "POST", body: JSON.stringify({ period, firstDay, lastDay, paidOn, rent, charges }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setMsg({ tone: "warn", text: d.error ?? "Échec" });
    setMsg(
      d.emailError
        ? { tone: "warn", text: `Quittance créée, mais l'email n'est pas parti : ${d.emailError}. Utilisez « Renvoyer » ci-dessous.` }
        : { tone: "ok", text: `Quittance de ${label} envoyée à ${d.emailedTo} ✓` },
    );
    onIssued();
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm muted">Vous avez reçu le virement du loyer ? Indiquez la période : la quittance est créée et envoyée au locataire par email.</p>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Période de la quittance">
        {(
          [
            ["month", "Mois complet"],
            ["partial", "Période partielle (au prorata des jours)"],
          ] as const
        ).map(([k, l]) => (
          <button key={k} type="button" role="radio" aria-checked={mode === k} className={mode === k ? "btn-primary py-2 text-sm" : "btn py-2 text-sm"} onClick={() => setMode(k)}>
            {l}
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {mode === "month" ? (
          <label className="field">
            <span>Mois du loyer</span>
            <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
          </label>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <label className="field">
              <span>Du</span>
              <input type="date" value={from} onChange={(e) => changeFrom(e.target.value)} />
            </label>
            <label className="field">
              <span>Au</span>
              <input type="date" value={to} min={from} max={period ? lastOfMonth(period) : undefined} onChange={(e) => setTo(e.target.value)} />
            </label>
          </div>
        )}
        <label className="field">
          <span>Virement reçu le</span>
          <input type="date" value={paidOn} max={today()} onChange={(e) => setPaidOn(e.target.value)} />
        </label>
        <label className="field">
          <span>Loyer hors charges (€)</span>
          <input inputMode="decimal" value={rent} onChange={(e) => setRent(e.target.value)} />
        </label>
        <label className="field">
          <span>Charges (€)</span>
          <input inputMode="decimal" value={charges} onChange={(e) => setCharges(e.target.value)} />
        </label>
      </div>
      {mode === "partial" && !spanOk && <p className="notice notice-warn">La période doit commencer et finir dans le même mois, la fin après le début.</p>}
      {mode === "partial" && spanOk && sp && (
        <p className="text-sm muted">
          Prorata : {sp.days} jour{sp.days > 1 ? "s" : ""} sur {sp.total} ({label}). Montants calculés depuis le bail, modifiables si besoin.
        </p>
      )}
      {already && <p className="notice notice-info">La quittance de {periodLabel(period)} a déjà été émise. Vous pouvez la renvoyer depuis la liste.</p>}
      {msg && <p className={`notice notice-${msg.tone}`}>{msg.text}</p>}
      <button className="btn-primary self-start" disabled={busy || already || !valid} onClick={submit}>
        {busy ? "Envoi…" : `✓ Virement reçu — envoyer la quittance${valid ? ` (${euros(total)})` : ""}`}
      </button>
    </div>
  );
}

function ReceiptList({ receipts, role }: { receipts: Receipt[]; role: "OWNER" | "TENANT" }) {
  const leaseId = useLeaseId();
  if (!receipts.length) return <p className="text-sm muted">Aucune quittance pour l&apos;instant.</p>;
  return (
    <ul className="flex flex-col divide-y text-sm" style={{ borderColor: "var(--line)" }}>
      {receipts.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-2.5" style={{ borderColor: "var(--line)" }}>
          <span className="min-w-0">
            <span className="block font-medium first-letter:uppercase">{receiptLabel(r.period, r)} · {euros(r.rentCents + r.chargesCents)}</span>
            <span className="block text-[13px] muted">
              Payé le {fmtDay(r.paidOn)}
              {role === "OWNER" && (r.emailedAt ? ` · envoyée à ${r.emailedTo}` : " · pas encore envoyée par email")}
            </span>
          </span>
          <span className="flex gap-2">
            <a className="btn py-1.5 text-sm" href={withLease(`/api/receipts/${r.id}/download`, leaseId)}>Télécharger</a>
            {role === "OWNER" && <ResendReceipt id={r.id} />}
          </span>
        </li>
      ))}
    </ul>
  );
}

function ResendReceipt({ id }: { id: string }) {
  const leaseId = useLeaseId();
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  return (
    <button
      className="btn py-1.5 text-sm"
      disabled={state === "busy"}
      onClick={async () => {
        setState("busy");
        const r = await fetch(withLease(`/api/receipts/${id}/email`, leaseId), { method: "POST" });
        const d = await r.json().catch(() => ({}));
        setState(r.ok ? "done" : "idle");
        if (!r.ok) alert(d.error ?? "Échec de l'envoi");
      }}
    >
      {state === "busy" ? "Envoi…" : state === "done" ? "Envoyée ✓" : "Renvoyer"}
    </button>
  );
}
