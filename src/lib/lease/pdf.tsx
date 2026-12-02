import { Document, Page, Text, View, renderToBuffer } from "@react-pdf/renderer";
import type { Signature } from "@prisma/client";
import { leaseSections, type LeaseConditions, type LeaseTenantParty, type Section } from "./template";
import { tenantSignature } from "../signing";
import { Footer, Header, Table, registerFonts, s } from "../pdf/styles";
import { CertificateSection, SignatureBoxes } from "../pdf/certificate";
import { stampPageNumbers } from "../pdf/merge";

const TITLE = "Contrat de location — Logement meublé";

function Body({ sections }: { sections: Section[] }) {
  return (
    <>
      {sections.map((sec, i) => (
        <View key={i}>
          <Text style={i === 0 ? s.title : s.h2} minPresenceAhead={40}>
            {sec.title}
          </Text>
          {sec.blocks.map((b, j) => {
            if (b.kind === "p") return <Text key={j} style={s.p}>{b.text}</Text>;
            if (b.kind === "h") return <Text key={j} style={s.h3} minPresenceAhead={30}>{b.text}</Text>;
            if (b.kind === "list")
              return (
                <View key={j} style={{ marginBottom: 4 }}>
                  {b.items.map((it, k) => (
                    <View key={k} style={s.li} wrap={false}>
                      <Text style={s.bullet}>{b.ordered ? `${k + 1}.` : "•"}</Text>
                      <Text style={{ flex: 1, textAlign: "justify" }}>{it}</Text>
                    </View>
                  ))}
                </View>
              );
            const cols = b.rows[0]?.length ?? 2;
            const widths = cols === 3 ? [24, 38, 38] : [32, 68];
            return <Table key={j} head={b.head?.[0] === "" ? [...b.head] : b.head ? [...b.head] : undefined} rows={b.rows} widths={widths} />;
          })}
        </View>
      ))}
    </>
  );
}

export async function renderLeasePdf(
  lease: { conditions: LeaseConditions; ownerFields: Record<string, string>; tenants: LeaseTenantParty[]; solidarity: boolean },
  signatures: Signature[],
): Promise<Uint8Array> {
  registerFonts();
  const sections = leaseSections(lease.conditions, lease.ownerFields, lease.tenants, { solidarity: lease.solidarity });
  const owner = signatures.find((x) => x.role === "OWNER");
  const single = lease.tenants.length <= 1;
  // un seul locataire : la case d'origine ; colocation : une case par locataire
  const tenantBoxes = single
    ? [{ title: "Le locataire", sig: tenantSignature(signatures, lease.tenants[0]?.userId ?? null, true), extra: lease.conditions.tenantName }]
    : lease.tenants.map((t, i) => ({ title: `Locataire ${i + 1}`, sig: tenantSignature(signatures, t.userId, false), extra: t.name }));
  const doc = (
    <Document title={TITLE} author={lease.conditions.ownerName} language="fr">
      <Page size="A4" style={s.page}>
        <Header left={TITLE} />
        <Footer left={TITLE} />
        <Body sections={sections} />
        <SignatureBoxes
          boxes={[
            { title: "Le bailleur", sig: owner, extra: lease.conditions.ownerName },
            ...tenantBoxes,
          ]}
        />
        {signatures.length > 0 && <CertificateSection signatures={signatures} />}
      </Page>
    </Document>
  );
  return stampPageNumbers(new Uint8Array(await renderToBuffer(doc)));
}
