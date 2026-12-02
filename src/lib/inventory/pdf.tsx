import { Document, Image, Page, Text, View, renderToBuffer } from "@react-pdf/renderer";
import type { Photo, Signature } from "@prisma/client";
import sharp from "sharp";
import { FURNITURE_SECTION, GRADES, roomTitle, type InventoryStructure } from "./template";
import type { LeaseConditions } from "../lease/template";
import { Footer, Header, Table, fmtDateTime, registerFonts, s } from "../pdf/styles";
import { CertificateSection, SignatureBoxes } from "../pdf/certificate";
import { tenantSignature } from "../signing";
import { stampPageNumbers } from "../pdf/merge";

const TITLE = "État des lieux contradictoire et inventaire du mobilier — Logement meublé";

export type PhotoWithBytes = Photo & { bytes: Buffer };

async function shrink(b: Buffer): Promise<Buffer> {
  try {
    return await sharp(b).rotate().resize(1000, 1000, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 70 }).toBuffer();
  } catch {
    return b;
  }
}

function frDateTime(local?: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(local ?? "");
  return m ? { date: `${m[3]}/${m[2]}/${m[1]}`, time: `${m[4]}h${m[5]}` } : { date: "………………", time: "………………" };
}

function pairs<T>(xs: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += 2) out.push(xs.slice(i, i + 2));
  return out;
}

function PhotoRow({ row }: { row: (PhotoWithBytes & { small: Buffer })[] }) {
  return (
    <View style={{ flexDirection: "row", gap: 8, marginBottom: 8 }}>
      {row.map((p) => (
        <View key={p.id} style={{ width: "48.5%" }}>
          <Image src={{ data: p.small, format: "jpg" }} style={{ height: 190, objectFit: "contain" }} />
          <Text style={s.small}>
            {p.caption ? `${p.caption} — ` : ""}prise le {fmtDateTime(p.takenAt)}
          </Text>
        </View>
      ))}
    </View>
  );
}

// Lignes de 2 photos, chaque ligne insécable, et le titre soudé à la première ligne
// (jamais un titre seul en bas de page). Pas de grille flexWrap à vignettes insécables :
// react-pdf plante quand une vignette tombe sur un saut de page.
function Photos({ title, photos }: { title: string; photos: (PhotoWithBytes & { small: Buffer })[] }) {
  if (photos.length === 0)
    return (
      <View style={{ marginBottom: 8 }} wrap={false}>
        <Text style={s.h3}>{title}</Text>
        <Text style={s.small}>Aucune photo.</Text>
      </View>
    );
  const [first, ...rest] = pairs(photos);
  return (
    <View style={{ marginBottom: 4 }}>
      <View wrap={false}>
        <Text style={s.h3}>{title}</Text>
        <PhotoRow row={first} />
      </View>
      {rest.map((row) => (
        <View key={row[0].id} wrap={false}>
          <PhotoRow row={row} />
        </View>
      ))}
    </View>
  );
}

export async function renderInventoryPdf(
  inv: { structure: InventoryStructure; values: Record<string, string>; conditions: LeaseConditions; tenants?: { userId: string | null; name: string }[] },
  photos: PhotoWithBytes[],
  signatures: Signature[],
): Promise<Uint8Array> {
  registerFonts();
  const { structure: st, values: v, conditions: c } = inv;
  const g = (k: string) => v[k] ?? "";
  const small = await Promise.all(photos.map(async (p) => ({ ...p, small: await shrink(p.bytes) })));
  const photosOf = (k: string) => small.filter((p) => p.sectionKey === k);
  const dt = frDateTime(g("ident.datetime"));
  const owner = signatures.find((x) => x.role === "OWNER");
  const tenant = signatures.filter((x) => x.role === "TENANT").at(-1);
  const tenants = inv.tenants ?? [];
  // un seul locataire : la case d'origine ; colocation : une case par locataire
  const tenantBoxes =
    tenants.length > 1
      ? tenants.map((t, i) => ({ title: `Locataire ${i + 1}`, sig: tenantSignature(signatures, t.userId, false), extra: t.name }))
      : [{ title: "Locataire", sig: tenantSignature(signatures, tenants[0]?.userId ?? null, true) ?? tenant, extra: c.tenantName }];
  const ownerRep = g("parties.ownerRep");
  const signedDate = owner || tenant ? new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris" }).format((tenant ?? owner)!.signedAt) : "………………";

  const doc = (
    <Document title={TITLE} author={c.ownerName} language="fr">
      <Page size="A4" style={s.page}>
        <Header left={TITLE} />
        {/* éléments fixes en tête : placés en fin de page, react-pdf plante sur les longs documents */}
        <Footer left="État des lieux d'entrée" />
        <Text style={s.title}>{TITLE}</Text>
        <Text style={s.p}>
          Établi contradictoirement entre les parties, conformément à l&apos;article 3-2 de la loi n° 89-462 du 6 juillet 1989 et au
          décret n° 2016-382 du 30 mars 2016. Le présent document est annexé au bail meublé portant sur le logement désigné
          ci-dessous. Il est établi en deux exemplaires originaux, un pour chaque partie, et complété par des photographies datées de
          chaque pièce.
        </Text>

        <Text style={s.h2}>1. Identification</Text>
        <Table
          widths={[30, 70]}
          head={["Rubrique", "Détail"]}
          rows={[
            ["Type d'état des lieux", "☒ Entrée ☐ Sortie"],
            ["Date et heure", `Le ${dt.date} à ${dt.time}`],
            ["Adresse du logement", c.edlAddress],
            ["Localisation", c.edlLocalisation],
            ["Description", c.edlDescription],
            ["Chauffage / eau chaude", `${g("ident.heating") || "………………"} / ${(c.hotWater ?? "").toLowerCase()}`],
          ]}
        />

        <Text style={s.h2}>2. Parties</Text>
        <Table
          widths={[22, 39, 39]}
          head={["", "Bailleur", "Locataire"]}
          rows={[
            ["Nom et prénom", c.ownerName.replace(/^(Madame|Monsieur)\s+/, ""), c.tenantName.replace(/^(Madame|Monsieur)\s+/, "")],
            ["Adresse", c.ownerCity, c.tenantAddressInPlace],
            ["Téléphone / email", g("parties.ownerContact") || "………………", g("parties.tenantContact") || "………………"],
            ["Représenté par", ownerRep || "—", g("parties.tenantRep") || "—"],
          ]}
        />

        <Text style={s.h2}>3. Relevé des compteurs</Text>
        <Table
          widths={[34, 24, 21, 21]}
          head={["Compteur", "N° de compteur", "Index à l'entrée", "Index à la sortie"]}
          rows={st.meters.map((m, i) => [m, g(`meter.${i}.number`), g(`meter.${i}.entree`), ""])}
        />
        {photosOf("meters").length > 0 && <Photos title="Photos — Compteurs" photos={photosOf("meters")} />}

        <Text style={s.h2}>4. Clés et moyens d&apos;accès</Text>
        <Table
          widths={[34, 16, 16, 34]}
          head={["Désignation", "Remis à l'entrée", "Restitués à la sortie", "Observations"]}
          rows={st.keys.map((k, i) => [k, g(`key.${i}.entree`), "", g(`key.${i}.obs`)])}
        />

        <Text style={s.h2}>5. Légende des états</Text>
        <Table widths={[25, 25, 25, 25]} rows={[GRADES.map((x) => `${x.code} — ${x.label}`), GRADES.map((x) => x.hint)]} />

        <Text style={s.h2} break>6. Relevé pièce par pièce</Text>
        <Text style={s.p}>Indiquer pour chaque élément sa nature (matériau, couleur) et son état avec le code N, B, U ou M.</Text>
        {st.rooms.map((room, ri) => {
          const title = roomTitle(room, c.parkingNumber);
          const rows = room.elements.map((el, i) => [el, g(`room.${room.key}.${i}.nature`), g(`room.${room.key}.${i}.entree`), "", g(`room.${room.key}.${i}.obs`)]);
          const extra = g(`room.${room.key}.extra.label`);
          if (extra) rows.push([extra, g(`room.${room.key}.extra.nature`), g(`room.${room.key}.extra.entree`), "", g(`room.${room.key}.extra.obs`)]);
          return (
            <View key={room.key}>
              <Text style={s.h3} minPresenceAhead={80}>6.{ri + 1} {title}</Text>
              <Table widths={[26, 24, 9, 9, 32]} head={["Élément", "Nature / matériau / couleur", "Entrée", "Sortie", "Observations"]} rows={rows} />
              <Photos title={`Photos — ${title.replace(/ — .*/, "")}`} photos={photosOf(room.key)} />
            </View>
          );
        })}

        <Text style={s.h2} break>7. Inventaire du mobilier et des équipements</Text>
        <Text style={s.p}>Les éléments marqués ★ sont obligatoires pour une location meublée (décret n° 2015-981 du 31 juillet 2015).</Text>
        <Table
          widths={[14, 34, 7, 9, 9, 27]}
          head={["Pièce", "Élément", "Qté", "Entrée", "Sortie", "Observations"]}
          rows={st.furniture.map((f) => [f.room, `${f.label}${f.mandatory ? " ★" : ""}`, g(`furn.${f.key}.qty`), g(`furn.${f.key}.entree`), "", g(`furn.${f.key}.obs`)])}
        />
        <Photos title="Photos — Mobilier et équipements" photos={photosOf(FURNITURE_SECTION)} />

        <Text style={s.h2}>8. Observations générales</Text>
        <View style={[s.table, { padding: 6, minHeight: 50 }]}>
          <Text>{g("general.obs") || "—"}</Text>
        </View>

        <View wrap={false}>
          <Text style={s.h2}>9. Signatures</Text>
          <Text style={s.p}>
            Les parties certifient l&apos;exactitude du présent état des lieux et de l&apos;inventaire. Le locataire peut demander à les
            compléter dans les 10 jours suivant l&apos;entrée, et pendant le premier mois de chauffe pour les éléments de chauffage.
          </Text>
          <Text style={s.p}>
            Entrée — fait à {g("sign.entree.place") || "………………"}, le {signedDate}.
          </Text>
          <SignatureBoxes
            boxes={[
              { title: "Bailleur (ou son représentant)", sig: owner, extra: ownerRep ? `${c.ownerName}, représentée par ${ownerRep}` : c.ownerName },
              ...tenantBoxes,
            ]}
          />
        </View>
        {signatures.length > 0 && <CertificateSection signatures={signatures} />}
      </Page>
    </Document>
  );
  return stampPageNumbers(new Uint8Array(await renderToBuffer(doc)));
}
