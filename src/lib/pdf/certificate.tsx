import { Image, Text, View } from "@react-pdf/renderer";
import type { Signature } from "@prisma/client";
import { fmtDateTime, s } from "./styles";

const ROLE = { OWNER: "Bailleur", TENANT: "Locataire" } as const;

export function CertificateSection({ signatures }: { signatures: Signature[] }) {
  return (
    <View break>
      <Text style={s.h2}>Certificat de signature</Text>
      <Text style={s.p}>
        Le présent document a été signé électroniquement par les parties ci-dessous (signature électronique simple, articles
        1366 et 1367 du Code civil). Pour chaque signature sont conservés la date et l&apos;heure, l&apos;adresse IP, le
        navigateur utilisé et l&apos;empreinte SHA-256 du contenu signé.
      </Text>
      {signatures.map((sig) => (
        <View key={sig.id} style={[s.table, { padding: 6 }]} wrap={false}>
          <Text style={{ fontWeight: "bold" }}>
            {ROLE[sig.role]} — {sig.signerName}
          </Text>
          <Text>Mention : « {sig.mention} »</Text>
          <Text>Signé le : {fmtDateTime(sig.signedAt)} (heure de Paris)</Text>
          <Text>Adresse IP : {sig.ip}</Text>
          <Text>Navigateur : {sig.userAgent.slice(0, 160)}</Text>
          {sig.role === "TENANT" && sig.passwordVerified && <Text>Identité vérifiée par le mot de passe personnel du locataire</Text>}
          <Text style={s.small}>Empreinte SHA-256 du contenu signé : {sig.contentHash}</Text>
          <Image src={sig.imagePng} style={{ height: 50, width: 150, objectFit: "contain", marginTop: 4 }} />
        </View>
      ))}
    </View>
  );
}

export function SignatureBoxes({ boxes }: { boxes: { title: string; sig?: Signature; extra?: string }[] }) {
  return (
    <View style={{ flexDirection: "row", gap: 12, marginTop: 6 }} wrap={false}>
      {boxes.map((b, i) => (
        <View key={i} style={[s.table, { flex: 1, padding: 6, minHeight: 100 }]}>
          <Text style={{ fontWeight: "bold" }}>{b.title}</Text>
          {b.extra && <Text style={s.small}>{b.extra}</Text>}
          {b.sig ? (
            <>
              <Text>« {b.sig.mention} »</Text>
              <Text>{b.sig.signerName}</Text>
              <Image src={b.sig.imagePng} style={{ height: 50, width: 150, objectFit: "contain" }} />
              <Text style={s.small}>Signé le {fmtDateTime(b.sig.signedAt)}</Text>
            </>
          ) : (
            <Text style={s.small}>Non signé</Text>
          )}
        </View>
      ))}
    </View>
  );
}
