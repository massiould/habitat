import { createHash } from "node:crypto";
import type { DocType, Phase, Role, Signature } from "@prisma/client";
import { db } from "./db";
import { HttpError } from "./http";
import { tenantSignature } from "./tenant-signature";

export { tenantSignature };

function stable(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(stable);
  if (v && typeof v === "object")
    return Object.fromEntries(
      Object.keys(v as object)
        .sort()
        .map((k) => [k, stable((v as Record<string, unknown>)[k])]),
    );
  return v;
}

export const contentHash = (content: unknown): string =>
  createHash("sha256").update(JSON.stringify(stable(content))).digest("hex");

export type SignInput = {
  docType: DocType;
  docId: string;
  phase?: Phase;
  role: Role;
  signerName: string;
  mention: string;
  imagePng: string;
  ip: string;
  userAgent: string;
  content: unknown;
  passwordVerified?: boolean;
  /** locataire qui signe (colocation : une signature par locataire) */
  userId?: string;
};

export async function recordSignature(i: SignInput): Promise<Signature> {
  const key = { docType: i.docType, docId: i.docId, phase: i.phase ?? null, role: i.role };
  const userId = i.role === "TENANT" ? (i.userId ?? null) : null;
  // un locataire désigné ne remplace que sa propre signature (et une éventuelle signature antérieure sans locataire)
  const where = userId ? { ...key, OR: [{ userId }, { userId: null }] } : key;
  return db.$transaction(async (tx) => {
    // verrou par document, rôle et locataire : un double appui ne crée qu'une signature
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${i.docType}:${i.docId}:${i.phase ?? ""}:${i.role}:${userId ?? ""}`}))`;
    await tx.signature.deleteMany({ where });
    return tx.signature.create({
      data: {
        ...key,
        userId,
        signerName: i.signerName,
        mention: i.mention,
        imagePng: i.imagePng,
        ip: i.ip,
        userAgent: i.userAgent,
        contentHash: contentHash(i.content),
        passwordVerified: i.passwordVerified ?? false,
      },
    });
  });
}

export async function invalidateSignatures(docType: DocType, docId: string, phase?: Phase): Promise<number> {
  const r = await db.signature.deleteMany({ where: { docType, docId, phase: phase ?? null } });
  return r.count;
}

export async function signaturesOf(docType: DocType, docId: string, phase?: Phase) {
  return db.signature.findMany({ where: { docType, docId, phase: phase ?? null }, orderBy: { signedAt: "asc" } });
}

/** Message 409 des signatures manquantes : nomme les parties en attente quand il y a plusieurs locataires. */
export async function missingSignaturesMessage(docType: DocType, docId: string, tenants: { userId: string | null; name: string }[], phase?: Phase): Promise<string> {
  const sigs = await signaturesOf(docType, docId, phase);
  const waiting: string[] = [];
  if (!sigs.some((s) => s.role === "OWNER")) waiting.push("le bailleur");
  for (const t of tenants) if (!tenantSignature(sigs, t.userId, tenants.length === 1)) waiting.push(t.name || "locataire");
  return tenants.length > 1 && waiting.length ? `En attente de : ${waiting.join(", ")}` : "Toutes les signatures sont nécessaires";
}

/** Signé par le bailleur et par chacun des locataires. */
export async function allSigned(docType: DocType, docId: string, tenantIds: (string | null)[], phase?: Phase): Promise<boolean> {
  const sigs = await signaturesOf(docType, docId, phase);
  if (!sigs.some((s) => s.role === "OWNER") || tenantIds.length === 0) return false;
  return tenantIds.every((id) => !!tenantSignature(sigs, id, tenantIds.length === 1));
}

const norm = (s: string) => s.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
export const mentionMatches = (given: string, expected: string) => norm(given ?? "") === norm(expected);

export function checkSignatureImage(png: unknown): string {
  if (typeof png !== "string" || !png.startsWith("data:image/png;base64,") || png.length > 600_000)
    throw new HttpError(422, "Signature manquante ou invalide");
  return png;
}

export function clientInfo(req: Request) {
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || req.headers.get("x-real-ip") || "inconnue";
  return { ip, userAgent: req.headers.get("user-agent") ?? "inconnu" };
}
