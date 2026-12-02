// Texte du contrat de location meublée. Les valeurs personnelles viennent
// de `conditions` (base de données) et des champs saisis par les parties.

export type Filler = "OWNER" | "TENANT";

export type LeaseFieldDef = {
  key: string;
  label: string;
  filledBy: Filler;
  type: "text" | "email" | "tel" | "date" | "choice";
  options?: string[];
  required: boolean;
  placeholder?: string;
};

export const LEASE_FIELDS: LeaseFieldDef[] = [
  { key: "tenantBirth", label: "Date et lieu de naissance", filledBy: "TENANT", type: "text", required: true, placeholder: "12/03/1990 à Toulouse" },
  { key: "tenantAddress", label: "Adresse actuelle", filledBy: "TENANT", type: "text", required: true },
  { key: "tenantEmail", label: "Email", filledBy: "TENANT", type: "email", required: true },
  { key: "tenantPhone", label: "Téléphone", filledBy: "TENANT", type: "tel", required: true },
  { key: "ownerStreet", label: "Adresse du bailleur (rue)", filledBy: "OWNER", type: "text", required: false },
  { key: "ownerEmail", label: "Email du bailleur", filledBy: "OWNER", type: "email", required: true },
  { key: "ownerPhone", label: "Téléphone du bailleur", filledBy: "OWNER", type: "tel", required: true },
  { key: "startDate", label: "Date de prise d'effet", filledBy: "OWNER", type: "date", required: true },
  { key: "iban", label: "IBAN", filledBy: "OWNER", type: "text", required: true },
  { key: "visaNumber", label: "Numéro de visa Visale", filledBy: "OWNER", type: "text", required: true },
  { key: "heating", label: "Chauffage", filledBy: "OWNER", type: "choice", options: ["individuel électrique", "individuel gaz", "collectif"], required: true },
  { key: "noiseZone", label: "Zone de bruit d'un aérodrome : le logement…", filledBy: "OWNER", type: "choice", options: ["est", "n'est pas"], required: true },
  { key: "pastDisaster", label: "Sinistres passés : le logement…", filledBy: "OWNER", type: "choice", options: ["n'a pas subi", "a subi"], required: true },
  { key: "signPlace", label: "Fait à", filledBy: "OWNER", type: "text", required: true },
  { key: "signDate", label: "Le", filledBy: "OWNER", type: "date", required: true },
];

export type LeaseConditions = {
  ownerName: string;
  ownerBirth: string;
  ownerCity: string;
  tenantName: string;
  dwellingSummary: string;
  address: string;
  localisation: string;
  housingType: string;
  legalRegime: string;
  constructionPeriod: string;
  surface: string;
  mainRooms: string;
  otherParts: string;
  hotWater: string;
  privateAccessories: string;
  commonParts: string;
  itTech: string;
  rent: string;
  rentWords: string;
  charges: string;
  total: string;
  deposit: string;
  depositWords: string;
  irlQuarter: string;
  irlValue: string;
  irlPublished: string;
  // état des lieux
  edlAddress: string;
  edlLocalisation: string;
  edlDescription: string;
  tenantAddressInPlace: string;
  parkingNumber: string;
};

/** Clés de LeaseConditions (liste statique : le type seul ne survit pas à l'exécution). */
export const CONDITION_KEYS: readonly (keyof LeaseConditions)[] = Object.keys({
  ownerName: 0, ownerBirth: 0, ownerCity: 0, tenantName: 0, dwellingSummary: 0, address: 0, localisation: 0, housingType: 0,
  legalRegime: 0, constructionPeriod: 0, surface: 0, mainRooms: 0, otherParts: 0, hotWater: 0, privateAccessories: 0,
  commonParts: 0, itTech: 0, rent: 0, rentWords: 0, charges: 0, total: 0, deposit: 0, depositWords: 0, irlQuarter: 0,
  irlValue: 0, irlPublished: 0, edlAddress: 0, edlLocalisation: 0, edlDescription: 0, tenantAddressInPlace: 0, parkingNumber: 0,
} satisfies Record<keyof LeaseConditions, 0>) as (keyof LeaseConditions)[];

export type Block =
  | { kind: "p"; text: string }
  | { kind: "h"; text: string }
  | { kind: "table"; head?: [string, string] | [string, string, string]; rows: string[][] }
  | { kind: "list"; ordered: boolean; items: string[] };

export type Section = { title: string; blocks: Block[] };

const BLANK = "…………………………";

export function frDate(iso?: string): string {
  if (!iso) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

export function checkboxes(options: string[], chosen?: string): string {
  return options.map((o) => `${o === chosen ? "☒" : "☐"} ${o}`).join(" · ");
}

/** Un locataire tel qu'il figure au bail (même forme que TenantParty). */
export type LeaseTenantParty = { userId: string | null; name: string; fields: Record<string, string>; position: number };

const COLOC = "Le présent bail est conclu avec plusieurs locataires (colocation à bail unique).";
const SOLIDARITY_YES =
  "Les colocataires sont tenus solidairement et indivisiblement au paiement du loyer et des charges, dans les limites prévues par l'article 8-1 de la loi n° 89-462.";
const SOLIDARITY_NO = "Les colocataires ne sont pas tenus solidairement.";

/**
 * Texte du bail. Le premier locataire figure dans le tableau des parties à côté du bailleur ;
 * chaque colocataire suivant a son propre tableau. Avec un seul locataire, le texte est celui d'avant la colocation.
 */
export function leaseSections(
  c: LeaseConditions,
  ownerFields: Record<string, string>,
  tenants: LeaseTenantParty[],
  opts: { solidarity: boolean },
): Section[] {
  const f: Record<string, string> = { ...ownerFields, ...(tenants[0]?.fields ?? {}) };
  const coloc = tenants.length > 1;
  const v = (k: string) => (f[k] && f[k].trim() ? f[k].trim() : BLANK);
  const tv = (t: LeaseTenantParty, k: string) => (t.fields[k] && t.fields[k].trim() ? t.fields[k].trim() : BLANK);
  const d = (k: string) => (f[k] ? frDate(f[k]) : BLANK);
  const opt = (k: string) => LEASE_FIELDS.find((x) => x.key === k)!.options!;
  const ownerAddress = f.ownerStreet?.trim() ? `${f.ownerStreet.trim()}, ${c.ownerCity}` : `${BLANK}, ${c.ownerCity}`;

  const sections: Section[] = [
    {
      title: "Contrat de location — Logement meublé",
      blocks: [
        {
          kind: "p",
          text: "Contrat de location d'un logement meublé à usage de résidence principale, soumis au titre I bis de la loi n° 89-462 du 6 juillet 1989 et au décret n° 2015-587 du 29 mai 2015.",
        },
      ],
    },
    {
      title: "Conditions essentielles",
      blocks: [
        {
          kind: "table",
          head: ["Rubrique", "Détail"],
          rows: [
            ["Bailleur", c.ownerName],
            ["Locataire", c.tenantName],
            ["Logement", c.dwellingSummary],
            ["Durée", "1 an, renouvelable par tacite reconduction"],
            ["Loyer mensuel", `${c.rent} € hors charges + ${c.charges} € de forfait de charges, soit ${c.total} €`],
            ["Dépôt de garantie", `${c.deposit} €`],
            ["Garantie", "Caution Visale (Action Logement)"],
            ["Paiement", "Par virement, entre le 1er et le 5 de chaque mois"],
          ],
        },
      ],
    },
    {
      title: "I. Désignation des parties",
      blocks: [
        {
          kind: "table",
          head: ["", "Le bailleur", coloc ? "Locataire 1" : "Le locataire"],
          rows: [
            ["Identité", `${c.ownerName}, personne physique`, coloc ? tenants[0].name : c.tenantName],
            ["Date et lieu de naissance", c.ownerBirth, v("tenantBirth")],
            ["Adresse", ownerAddress, v("tenantAddress")],
            ["Email", v("ownerEmail"), v("tenantEmail")],
            ["Téléphone", v("ownerPhone"), v("tenantPhone")],
          ],
        },
        ...tenants.slice(1).map(
          (t, i): Block => ({
            kind: "table",
            head: ["Rubrique", `Locataire ${i + 2}`],
            rows: [
              ["Identité", t.name],
              ["Date et lieu de naissance", tv(t, "tenantBirth")],
              ["Adresse", tv(t, "tenantAddress")],
              ["Email", tv(t, "tenantEmail")],
              ["Téléphone", tv(t, "tenantPhone")],
            ],
          }),
        ),
        {
          kind: "p",
          text: `Ci-après dénommés respectivement « le bailleur » et « ${coloc ? "les locataires" : "le locataire"} ». Le présent bail est conclu directement entre les parties, sans intermédiaire ni mandataire.`,
        },
      ],
    },
    {
      title: "II. Objet du contrat",
      blocks: [
        { kind: "p", text: "Le présent contrat a pour objet la location d'un logement meublé ainsi déterminé." },
        { kind: "h", text: "A. Consistance du logement" },
        {
          kind: "table",
          head: ["Élément", "Détail"],
          rows: [
            ["Adresse", c.address],
            ["Localisation", c.localisation],
            ["Type d'habitat", c.housingType],
            ["Régime juridique", c.legalRegime],
            ["Période de construction", c.constructionPeriod],
            ["Surface habitable", c.surface],
            ["Pièces principales", c.mainRooms],
            ["Autres parties du logement", c.otherParts],
            ["Chauffage", checkboxes(opt("heating"), f.heating)],
            ["Eau chaude sanitaire", c.hotWater],
          ],
        },
        { kind: "h", text: "B. Destination des locaux" },
        { kind: "p", text: "Usage exclusif d'habitation, à titre de résidence principale du locataire." },
        { kind: "h", text: "C. Locaux et équipements accessoires à usage privatif" },
        { kind: "p", text: c.privateAccessories },
        { kind: "h", text: "D. Parties et équipements à usage commun" },
        { kind: "p", text: c.commonParts },
        { kind: "h", text: "E. Technologies de l'information" },
        { kind: "p", text: c.itTech },
        { kind: "h", text: "F. Mobilier" },
        {
          kind: "p",
          text: "Le logement est loué meublé. Il comporte au minimum les éléments fixés par le décret n° 2015-981 du 31 juillet 2015 : literie avec couette ou couverture, dispositif d'occultation dans la chambre, plaques de cuisson, four ou micro-ondes, réfrigérateur avec compartiment congélation, vaisselle et ustensiles de cuisine, table et sièges, étagères de rangement, luminaires et matériel d'entretien ménager. Le détail figure dans l'inventaire annexé.",
        },
      ],
    },
    {
      title: "III. Date de prise d'effet et durée du contrat",
      blocks: [
        { kind: "p", text: `A. Date de prise d'effet : le ${d("startDate")}` },
        {
          kind: "p",
          text: "B. Durée du contrat : 1 an à compter de la date de prise d'effet. À son terme, le bail est reconduit tacitement pour un an, dans les mêmes conditions, sauf congé donné dans les formes légales.",
        },
        {
          kind: "p",
          text: "Le locataire peut mettre fin au bail à tout moment, avec un préavis d'un mois. Le bailleur peut donner congé pour la fin du bail, avec un préavis de trois mois, pour reprendre le logement, pour le vendre, ou pour un motif légitime et sérieux. Le congé est donné par lettre recommandée avec avis de réception, par acte de commissaire de justice ou par remise en main propre contre récépissé.",
        },
      ],
    },
    {
      title: "IV. Conditions financières",
      blocks: [
        { kind: "h", text: "A. Loyer" },
        {
          kind: "list",
          ordered: true,
          items: [
            `Loyer mensuel hors charges : ${c.rent} € (${c.rentWords}).`,
            "Zone tendue. Le logement est situé dans une zone d'urbanisation continue de plus de 50 000 habitants. Le loyer est soumis au décret fixant le montant maximum d'évolution des loyers à la relocation : OUI. Il est soumis au loyer de référence majoré fixé par arrêté préfectoral : NON.",
            `Révision. Le loyer est révisé chaque année à la date anniversaire du bail, selon la variation de l'indice de référence des loyers (IRL) publié par l'INSEE. Trimestre de référence : ${c.irlQuarter}, valeur ${c.irlValue} (publiée par l'INSEE le ${c.irlPublished}).`,
          ],
        },
        { kind: "h", text: "B. Charges récupérables" },
        {
          kind: "p",
          text: `Forfait de charges de ${c.charges.replace(/,00$/, "")} € par mois, sans régularisation. Le forfait est révisé chaque année dans les mêmes conditions que le loyer, selon la variation de l'IRL.`,
        },
        { kind: "h", text: "C. Modalités de paiement" },
        {
          kind: "p",
          text: `Le loyer et les charges sont payables mensuellement et d'avance, entre le 1er et le 5 de chaque mois, par virement sur le compte du bailleur. IBAN : ${v("iban")}. Une quittance est remise gratuitement au locataire qui en fait la demande, par email s'il l'accepte.`,
        },
        {
          kind: "table",
          head: ["Première échéance", "Montant"],
          rows: [
            ["Loyer hors charges", `${c.rent} €`],
            ["Forfait de charges", `${c.charges} €`],
            ["Total mensuel", `${c.total} €`],
          ],
        },
      ],
    },
    {
      title: "V. Travaux",
      blocks: [
        {
          kind: "p",
          text: "Aucuns travaux d'amélioration ou de mise en conformité n'ont été réalisés depuis la fin du dernier contrat de location.",
        },
      ],
    },
    {
      title: "VI. Garanties",
      blocks: [
        {
          kind: "p",
          text: `A. Dépôt de garantie : ${c.deposit} € (${c.depositWords}). Il est versé au bailleur à la signature. Il est restitué dans un délai d'un mois après la remise des clés si l'état des lieux de sortie est conforme à celui d'entrée, et de deux mois dans le cas contraire, déduction faite des sommes dues et justifiées.`,
        },
        {
          kind: "p",
          text: `B. Cautionnement Visale. Les obligations du locataire sont garanties par la caution Visale délivrée par Action Logement. Numéro de visa : ${v("visaNumber")}. Le visa certifié a été remis au bailleur. Les parties reconnaissent que les montants du loyer et des charges indiqués au bail sont identiques à ceux du visa.`,
        },
      ],
    },
    {
      title: "VII. Clause résolutoire",
      blocks: [
        { kind: "p", text: "Le bail sera résilié de plein droit dans les cas suivants :" },
        {
          kind: "list",
          ordered: false,
          items: [
            "défaut de paiement du loyer, des charges ou du dépôt de garantie, six semaines après un commandement de payer demeuré infructueux ;",
            "défaut d'assurance des risques locatifs, un mois après un commandement demeuré infructueux ;",
            "troubles de voisinage constatés par une décision de justice passée en force de chose jugée.",
          ],
        },
      ],
    },
    {
      title: "VIII. Honoraires",
      blocks: [
        { kind: "p", text: "Aucun honoraire n'est dû : le bail est conclu directement entre le bailleur et le locataire." },
      ],
    },
    {
      title: "IX. Obligations des parties et conditions particulières",
      blocks: [
        { kind: "p", text: "Le locataire s'engage à :" },
        {
          kind: "list",
          ordered: true,
          items: [
            "payer le loyer et les charges aux termes convenus ;",
            "user paisiblement du logement et du mobilier selon leur destination, et respecter le règlement de copropriété ;",
            "s'assurer contre les risques locatifs et en justifier à la remise des clés, puis chaque année à la demande du bailleur ;",
            "prendre à sa charge l'entretien courant du logement, des équipements et du mobilier, ainsi que les menues réparations, y compris l'entretien annuel de la chaudière ou du chauffe-eau le cas échéant ;",
            "répondre des dégradations et pertes survenues pendant la location, sauf force majeure, faute du bailleur ou fait d'un tiers ;",
            "ne pas sous-louer ni céder le bail, y compris sur une plateforme de location de courte durée, sans l'accord écrit du bailleur ;",
            "ne pas transformer les lieux ni déplacer le mobilier hors du logement sans l'accord écrit du bailleur ;",
            "laisser exécuter les travaux nécessaires et, en cas de congé ou de vente, permettre les visites deux heures par jour ouvrable, hors jours fériés ;",
            "informer sans délai le bailleur de tout sinistre ou dégradation ;",
            "ne pas utiliser de barbecue, quel qu'il soit (charbon, gaz ou électrique), sur le balcon ni dans le logement.",
          ],
        },
        { kind: "p", text: "Le bailleur s'engage à :" },
        {
          kind: "list",
          ordered: true,
          items: [
            "remettre un logement décent, en bon état d'usage et de réparation, avec un mobilier en bon état de fonctionnement ;",
            "assurer au locataire la jouissance paisible du logement ;",
            "entretenir les locaux et faire les réparations autres que locatives ;",
            "remettre gratuitement une quittance au locataire qui en fait la demande.",
          ],
        },
      ],
    },
    {
      title: "X. Informations",
      blocks: [
        {
          kind: "list",
          ordered: false,
          items: [
            `Zone de bruit. Le logement ${checkboxes(opt("noiseZone"), f.noiseZone)} situé dans une zone d'exposition au bruit d'un aérodrome.`,
            `Sinistres passés. À sa connaissance, le bailleur déclare que le logement ${checkboxes(opt("pastDisaster"), f.pastDisaster)} un sinistre ayant donné lieu au versement d'une indemnité au titre des catastrophes naturelles ou technologiques.`,
          ],
        },
      ],
    },
    {
      title: "XI. Élection de domicile",
      blocks: [
        {
          kind: "p",
          text: "Pour l'exécution du présent contrat, le bailleur fait élection de domicile à l'adresse indiquée en tête du bail, et le locataire dans les lieux loués.",
        },
      ],
    },
    {
      title: "XII. Annexes",
      blocks: [
        { kind: "p", text: "Sont annexées et jointes au présent contrat les pièces suivantes :" },
        {
          kind: "list",
          ordered: true,
          items: [
            "la notice d'information relative aux droits et obligations des locataires et des bailleurs, dans sa version en vigueur fixée par l'arrêté du 29 mai 2015 modifié par l'arrêté du 16 février 2023 ;",
            "le dossier de diagnostic technique : diagnostic de performance énergétique et état des risques et pollutions ;",
            "l'état des lieux d'entrée et l'inventaire détaillé du mobilier, établi et transmis séparément.",
          ],
        },
      ],
    },
    {
      title: "Signatures",
      blocks: [
        {
          kind: "p",
          text: `Fait à ${v("signPlace")}, le ${d("signDate")}, en deux exemplaires originaux, dont un remis à chaque partie. Le présent bail est signé électroniquement ; chaque partie le télécharge depuis l'espace sécurisé de la location.`,
        },
        {
          kind: "p",
          text: "La signature électronique de chaque partie, précédée de la mention « Lu et approuvé », vaut paraphe de chaque page du présent bail et de ses annexes.",
        },
      ],
    },
  ];
  if (coloc) {
    const at = sections.findIndex((x) => x.title === "I. Désignation des parties") + 1;
    sections.splice(at, 0, {
      title: "Colocation",
      blocks: [
        { kind: "p", text: COLOC },
        { kind: "p", text: opts.solidarity ? SOLIDARITY_YES : SOLIDARITY_NO },
      ],
    });
  }
  return sections;
}

export function missingFields(role: Filler, f: Record<string, string>): LeaseFieldDef[] {
  return LEASE_FIELDS.filter((d) => d.filledBy === role && d.required && !(f[d.key] ?? "").trim());
}
