"use client";
import { useState } from "react";
import SignaturePad from "@/components/SignaturePad";
import { usePendingPhotos } from "@/components/edl/PhotoBlock";
import { TextIn } from "@/components/edl/Fields";
import { useLeaseId, withLease } from "@/components/useLeaseId";
import type { InvData } from "@/app/edl/page";
import { tenantSignature } from "@/lib/tenant-signature";

const bare = (n: string) => n.replace(/^(Madame|Monsieur)\s+/, "");

type Choice = { userId: string; name: string; needInitials: boolean };

function SignForm({
  role,
  defaultName,
  needInitials: ownerNeedsInitials,
  choices = [],
  onDone,
}: {
  role: "OWNER" | "TENANT";
  defaultName: string;
  needInitials: boolean;
  /** locataires qui peuvent signer sur place (colocation : à choisir) */
  choices?: Choice[];
  onDone: () => void;
}) {
  const leaseId = useLeaseId();
  const [tenantUserId, setTenantUserId] = useState(choices.length === 1 ? choices[0].userId : "");
  const chosen = choices.find((c) => c.userId === tenantUserId);
  const needInitials = role === "TENANT" && choices.length > 0 ? !!chosen?.needInitials : ownerNeedsInitials;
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
      body: JSON.stringify({
        role,
        tenantUserId: role === "TENANT" ? tenantUserId || undefined : undefined,
        signerName: name,
        mention,
        imagePng: png,
        initialsPng: needInitials ? initialsPng : undefined,
        tenantPassword: role === "TENANT" ? pw : undefined,
      }),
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
      {role === "TENANT" && choices.length > 1 && (
        <label className="field">
          <span>Locataire qui signe</span>
          <select
            value={tenantUserId}
            onChange={(e) => {
              setTenantUserId(e.target.value);
              const c = choices.find((x) => x.userId === e.target.value);
              if (c) setName(bare(c.name));
            }}
          >
            <option value="">— choisir —</option>
            {choices.map((c) => (
              <option key={c.userId} value={c.userId}>{c.name}</option>
            ))}
          </select>
        </label>
      )}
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
      <button className="btn-primary" disabled={busy || !png || !mention || !name || (role === "TENANT" && (!pw || (choices.length > 0 && !tenantUserId))) || (needInitials && !initialsPng)} onClick={submit}>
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
  const tenants = data.tenants ?? [];
  const single = tenants.length <= 1;
  // locataires qui n'ont pas encore signé (chacun signe pour lui-même)
  const waiting: Choice[] = tenants.flatMap((t, i) =>
    t.userId && !tenantSignature(data.signatures, t.userId, single) ? [{ userId: t.userId, name: t.name, needInitials: !data.initials?.TENANTS?.[i] }] : [],
  );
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
      ) : waiting.length > 0 ? (
        <>
          <p className="rounded-lg bg-blue-50 p-3 text-sm">
            Bailleur : signé par {ownerSig.signerName} ✓<br />
            <b>{single ? "Passez maintenant le téléphone au locataire." : `Passez maintenant le téléphone à chaque locataire (${waiting.length} en attente).`}</b>
          </p>
          <SignForm
            key={waiting.map((w) => w.userId).join()}
            role="TENANT"
            defaultName={single ? bare(data.parties.tenant) : waiting.length === 1 ? bare(waiting[0].name) : ""}
            needInitials={!data.initials?.TENANT}
            choices={waiting}
            onDone={done}
          />
        </>
      ) : null}
    </div>
  );
}
