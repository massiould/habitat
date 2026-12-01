import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { registerFonts } from "../pdf/styles";
import { euros, periodBounds, periodLongBounds, span } from "./amounts";

export type ReceiptData = {
  number: string;
  period: string;
  /** période partielle (null = mois complet) */
  firstDay?: number | null;
  lastDay?: number | null;
  rentCents: number;
  chargesCents: number;
  paidOn: Date;
  issuedAt: Date;
  ownerName: string;
  ownerAddress: string;
  ownerEmail?: string;
  ownerPhone?: string;
  tenantName: string;
  tenantEmail?: string;
  tenantPhone?: string;
  address: string;
  dwellingSummary?: string;
  signPlace: string;
  /** IBAN masqué du bailleur (compte crédité) */
  ibanMasked?: string;
  appUrl?: string;
  /** signature du bailleur (data:image/png), reprise du bail signé */
  ownerSignaturePng?: string;
};

const NAVY = "#1b2a4e";
const TEAL = "#17a398";
const ACCENT = "#c8641e";
const GREY = "#6b7280";
const ROW = "#d4eeeb";
const BOX = "#f1f2f4";

const st = StyleSheet.create({
  page: { fontFamily: "DejaVu", fontSize: 9, lineHeight: 1.4, color: "#1f2937", paddingTop: 40, paddingBottom: 40, paddingHorizontal: 36 },
  header: { alignItems: "flex-end", marginBottom: 34 },
  title: { fontSize: 28, fontWeight: "bold", color: NAVY, textAlign: "right", lineHeight: 1.1 },
  subtitle: { fontSize: 11, color: NAVY, textAlign: "right" },
  body: { flexDirection: "row", gap: 22 },
  side: { width: 118 },
  sideTitle: { fontSize: 7.5, fontWeight: "bold", color: NAVY, textTransform: "uppercase", marginBottom: 3 },
  sideText: { fontSize: 7.5, color: GREY, lineHeight: 1.45 },
  sideBlock: { marginBottom: 16, paddingTop: 6, borderTopWidth: 1.5, borderColor: TEAL },
  main: { flex: 1 },
  topRow: { flexDirection: "row", marginBottom: 26 },
  propTitle: { fontSize: 13, fontWeight: "bold", color: ACCENT },
  propLine: { fontSize: 11, color: ACCENT },
  concern: { backgroundColor: BOX, padding: 10, marginTop: 14, color: GREY, fontWeight: "bold", fontSize: 9 },
  legal: { backgroundColor: "#f8f9fa", padding: 12, marginTop: 6, marginHorizontal: 14, color: "#4b5563", fontSize: 8.5, textAlign: "justify" },
  amountsHead: { flexDirection: "row", justifyContent: "flex-end", marginTop: 22, marginBottom: 4 },
  colHead: { width: 70, textAlign: "right", fontSize: 7.5, color: GREY, textTransform: "uppercase" },
  row: { flexDirection: "row", alignItems: "center", backgroundColor: ROW, paddingVertical: 9, paddingHorizontal: 12, marginBottom: 2 },
  rowLabel: { flex: 1, fontWeight: "bold", color: NAVY, fontSize: 9.5, textTransform: "uppercase" },
  cell: { width: 70, textAlign: "right", fontSize: 9.5 },
  total: { flexDirection: "row", alignItems: "center", backgroundColor: TEAL, paddingVertical: 10, paddingHorizontal: 12, marginTop: 2 },
  totalLabel: { flex: 1, fontWeight: "bold", color: "#fff", fontSize: 10 },
  totalCell: { width: 70, textAlign: "right", fontWeight: "bold", color: "#fff", fontSize: 10.5 },
  footer: { position: "absolute", bottom: 22, left: 36, right: 36, fontSize: 7, color: "#9ca3af", textAlign: "center" },
});

const fmtDate = (d: Date) => new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "Europe/Paris" }).format(d).replace(/^1 /, "1er ");

function SideBlock({ title, lines }: { title: string; lines: (string | undefined)[] }) {
  const shown = lines.filter(Boolean) as string[];
  if (!shown.length) return null;
  return (
    <View style={st.sideBlock}>
      <Text style={st.sideTitle}>{title}</Text>
      {shown.map((l, i) => (
        <Text key={i} style={st.sideText}>
          {l}
        </Text>
      ))}
    </View>
  );
}

/** Adresse sur plusieurs lignes : « 1 rue X, 31000 Toulouse » → [« 1 rue X », « 31000 Toulouse »] */
const addressLines = (a: string) => a.split(/,\s*/).filter(Boolean);

export async function renderReceiptPdf(r: ReceiptData): Promise<Uint8Array> {
  registerFonts();
  const period = periodLongBounds(r.period, r);
  const { from, to } = periodBounds(r.period, r);
  const sp = span(r.period, r);
  const kind = sp.partial ? `prorata : ${sp.days} jour${sp.days > 1 ? "s" : ""} sur ${sp.total}` : "mensuel";
  const total = r.rentCents + r.chargesCents;
  const amounts: [string, number][] = [
    ["Loyer", r.rentCents],
    ["Provisions sur charges", r.chargesCents],
  ];
  const doc = (
    <Document title={`Quittance de loyer ${period}`} author={r.ownerName} language="fr">
      <Page size="A4" style={st.page}>
        <View style={st.header}>
          <View>
            <Text style={st.title}>Quittance</Text>
            <Text style={st.subtitle}>{period}</Text>
            <Text style={st.subtitle}>{kind[0].toUpperCase() + kind.slice(1)} · N° {r.number}</Text>
          </View>
        </View>

        <View style={st.body}>
          {/* colonne d'informations */}
          <View style={st.side}>
            <SideBlock title="Locataire" lines={[r.tenantName, ...addressLines(r.address), r.tenantEmail, r.tenantPhone]} />
            <SideBlock title="Bailleur" lines={[r.ownerName, ...addressLines(r.ownerAddress), r.ownerEmail, r.ownerPhone]} />
            <SideBlock title="Références" lines={[`Quittance n° ${r.number}`, `Émise le ${fmtDate(r.issuedAt)}`]} />
            <SideBlock
              title="Mode de paiement"
              lines={["Virement bancaire", r.ibanMasked ? `sur le compte ${r.ibanMasked}` : undefined, `reçu le ${fmtDate(r.paidOn)}`]}
            />
            <SideBlock title="Votre espace" lines={["Retrouvez vos quittances, votre bail et l'état des lieux sur votre espace en ligne.", r.appUrl]} />
          </View>

          {/* contenu */}
          <View style={st.main}>
            <View style={st.topRow}>
              <Text style={{ flex: 1 }}>
                {r.signPlace ? `${r.signPlace}, le ` : "Le "}
                {fmtDate(r.issuedAt)},
              </Text>
              <View style={{ flex: 1 }}>
                <Text>{r.tenantName}</Text>
                {addressLines(r.address).map((l, i) => (
                  <Text key={i}>{l}</Text>
                ))}
              </View>
            </View>

            <Text style={st.propTitle}>{r.dwellingSummary?.split(" — ")[0].trim() || "Logement loué"}</Text>
            <Text style={st.propLine}>{r.address}</Text>
            <Text style={{ marginTop: 6 }}>
              <Text style={{ fontWeight: "bold", color: NAVY }}>Locataire : </Text>
              {r.tenantName}
            </Text>

            <Text style={st.concern}>Concernant votre quittance de loyer {period} ({kind}).</Text>
            <Text style={st.legal}>
              Je soussigné(e) {r.ownerName}, bailleur du logement désigné ci-dessus, déclare avoir reçu de {r.tenantName} la somme de{" "}
              {euros(total)} au titre du loyer et des charges pour la période du {from} au {to}, et lui en donne quittance.
              {"\n\n"}
              La quittance de loyer est un titre d&apos;occupation : elle peut servir de justificatif de domicile dans vos démarches
              administratives. Cette quittance ne concerne que la période {period}, sans préjudice du terme en cours, sous réserve des
              droits et actions du bailleur. Sa délivrance n&apos;emporte pas présomption de paiement des termes antérieurs. Elle annule
              tous les reçus qui auraient pu être donnés pour acompte versé sur le présent terme.
            </Text>

            <View style={st.amountsHead}>
              <Text style={st.colHead}>Montants appelés</Text>
              <Text style={st.colHead}>Montants réglés</Text>
            </View>
            {amounts.map(([label, c]) => (
              <View key={label} style={st.row}>
                <Text style={st.rowLabel}>{label}</Text>
                <Text style={st.cell}>{euros(c)}</Text>
                <Text style={st.cell}>{euros(c)}</Text>
              </View>
            ))}
            <View style={st.total}>
              <Text style={st.totalLabel}>Montant total réglé pour la période</Text>
              <Text style={st.totalCell}>{euros(total)}</Text>
            </View>

            <View style={{ marginTop: 22, marginLeft: "45%" }} wrap={false}>
              <Text style={{ color: GREY, fontSize: 8 }}>Le bailleur</Text>
              <Text style={{ fontWeight: "bold", color: NAVY }}>{r.ownerName}</Text>
              {r.ownerSignaturePng ? (
                <Image src={r.ownerSignaturePng} style={{ height: 55, width: 160, objectFit: "contain", marginTop: 4 }} />
              ) : null}
            </View>
          </View>
        </View>

        <Text style={st.footer} fixed>
          Quittance délivrée en application de l&apos;article 21 de la loi n° 89-462 du 6 juillet 1989. À conserver.
        </Text>
      </Page>
    </Document>
  );
  return new Uint8Array(await renderToBuffer(doc));
}
