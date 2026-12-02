"use client";
import { useState } from "react";
import SignaturePad from "@/components/SignaturePad";
import { usePendingPhotos } from "@/components/edl/PhotoBlock";
import { TextIn } from "@/components/edl/Fields";
import { useLeaseId, withLease } from "@/components/useLeaseId";
import type { InvData } from "@/app/edl/page";

const bare = (n: string) => n.replace(/^(Madame|Monsieur)\s+/, "");

function SignForm({ role, defaultName, needInitials, onDone }: { role: "OWNER" | "TENANT"; defaultName: string; needInitials: boolean; onDone: () => void }) {
  const leaseId = useLeaseId();
  const [name, setName] = useState(defaultName);
  const [mention, setMention] = useState("");
  const [png, setPng] = useState<string | null>(null);
  const [initialsPng, setInitialsPng] = useState<string | null>(null);
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit() {
    setBusy(true);
    setErr("");
    const r = await fetch(withLease("/api/inventory/sign", leaseId), {
      method: "POST",
      body: JSON.stringify({ role, signerName: name, mention, imagePng: png, initialsPng: needInitials ? initialsPng : undefined, tenantPassword: role === "TENANT" ? pw : undefined }),
    });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setErr(d.error ?? "Erreur");
    if (d.pdfError || d.emailError) alert(d.pdfError ?? d.emailError);
    onDone();
  }

  return (
    <div className="card flex flex-col gap-3">
      <p className="font-semibold">{role === "OWNER" ? "Signature du bailleur (ou de son représentant)" : "Signature du locataire"}</p>
      <label className="field">
        <span>Nom et prénom du signataire</span>
        <input value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      {role === "TENANT" && (
        <label className="field">
          <span>Mot de passe personnel du locataire (pour confirmer son identité)</span>
          <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="off" />
        </label>
      )}
      <label className="field">
        <span>Recopiez « Certifié exact »</span>
        <input value={mention} onChange={(e) => setMention(e.target.value)} placeholder="Certifié exact" />
      </label>
      <SignaturePad onChange={setPng} />
      {needInitials && (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium">Initiales <span className="font-normal muted">(en bas de chaque page)</span></p>
          <SignaturePad size="initials" hint="Initiales" onChange={setInitialsPng} />
        </div>
      )}
      {err && <p className="text-sm text-red-700">{err}</p>}
      <button className="btn-primary" disabled={busy || !png || !mention || !name || (role === "TENANT" && !pw) || (needInitials && !initialsPng)} onClick={submit}>
        {busy ? (role === "TENANT" ? "Signature et création du PDF…" : "Envoi…") : "Signer"}
      </button>
    </div>
  );
}

export default function SignStep({
  data,
  values,
  set,
  pending,
  flush,
  reload,
}: {
  data: InvData;
  values: Record<string, string>;
  set: (k: string, v: string) => void;
  pending: number;
  flush: () => Promise<void>;
  reload: () => Promise<void> | void;
}) {
  const leaseId = useLeaseId();
  const photosPending = usePendingPhotos(() => reload()).filter((p) => !p.error).length;
  const s = data.structure;
  if (data.locked)
    return (
      <div className="card flex flex-col gap-2">
        <p className="font-medium">Signé par les deux parties ✓</p>
        <p className="text-sm">Le PDF a été envoyé par email aux deux parties. Le locataire peut aussi le télécharger depuis son espace.</p>
        {data.hasPdf && <a className="btn-primary text-center" href={withLease("/api/inventory/download", leaseId)}>Télécharger le PDF</a>}
      </div>
    );

  const ungraded =
    s.rooms.reduce((n, r) => n + r.elements.filter((_, i) => !values[`room.${r.key}.${i}.entree`]).length, 0) +
    s.furniture.filter((f) => !values[`furn.${f.key}.entree`]).length;
  const roomsWithoutPhoto = s.rooms.filter((r) => !data.photos.some((p) => p.sectionKey === r.key)).map((r) => data.roomTitles[r.key]);
  const ownerSig = data.signatures.find((x) => x.role === "OWNER");
  const tenantSig = data.signatures.find((x) => x.role === "TENANT");
  const blocked = pending > 0 || photosPending > 0;
  const missingBasics = !values["ident.datetime"] || !values["sign.entree.place"];
  const done = async () => {
    await reload();
  };

  return (
    <div className="flex flex-col gap-3">
      <label className="field">
        <span>Fait à</span>
        <TextIn k="sign.entree.place" v={values} set={set} placeholder="Toulouse" />
      </label>
      <div className="card flex flex-col gap-1 text-sm">
        <p className="font-medium">Vérification avant signature</p>
        <p>{ungraded === 0 ? "Tous les éléments ont un état ✓" : `${ungraded} élément(s) sans état (N/B/U/M) — vous pouvez signer quand même`}</p>
        <p>{roomsWithoutPhoto.length ? `Pièces sans photo : ${roomsWithoutPhoto.join(", ")}` : "Chaque pièce a au moins une photo ✓"}</p>
        {!values["ident.datetime"] && <p className="text-red-700">Renseignez la date et l&apos;heure à l&apos;étape 1.</p>}
        {pending > 0 && <p className="text-amber-800">{pending} saisie(s) pas encore enregistrée(s)… <button className="underline" onClick={() => flush()}>Réessayer</button></p>}
        {photosPending > 0 && <p className="text-amber-800">{photosPending} photo(s) en cours d&apos;envoi — attendez la fin avant de signer.</p>}
        <p style={{ color: "var(--muted)" }}>Toute modification après une signature annule les signatures.</p>
      </div>

      {blocked || missingBasics ? null : !ownerSig ? (
        <SignForm role="OWNER" defaultName={values["parties.ownerRep"] || bare(data.parties.owner)} needInitials={!data.initials?.OWNER} onDone={done} />
      ) : !tenantSig ? (
        <>
          <p className="rounded-lg bg-blue-50 p-3 text-sm">
            Bailleur : signé par {ownerSig.signerName} ✓<br />
            <b>Passez maintenant le téléphone au locataire.</b>
          </p>
          <SignForm role="TENANT" defaultName={bare(data.parties.tenant)} needInitials={!data.initials?.TENANT} onDone={done} />
        </>
      ) : null}
    </div>
  );
}
