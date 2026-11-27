import { createHash } from "node:crypto";
import type { DocType, Phase, Role, Signature } from "@prisma/client";
import { db } from "./db";
import { HttpError } from "./http";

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
};

export async function recordSignature(i: SignInput): Promise<Signature> {
  const where = { docType: i.docType, docId: i.docId, phase: i.phase ?? null, role: i.role };
  return db.$transaction(async (tx) => {
    // verrou par document et rôle : un double appui ne crée qu'une signature
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${i.docType}:${i.docId}:${i.phase ?? ""}:${i.role}`}))`;
    await tx.signature.deleteMany({ where });
    return tx.signature.create({
      data: {
        ...where,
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

export async function bothSigned(docType: DocType, docId: string, phase?: Phase): Promise<boolean> {
  const roles = new Set((await signaturesOf(docType, docId, phase)).map((s) => s.role));
  return roles.has("OWNER") && roles.has("TENANT");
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
