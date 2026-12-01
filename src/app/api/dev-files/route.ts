import { readFile } from "node:fs/promises";
import { requireRole } from "@/lib/auth";
import { HttpError, route } from "@/lib/http";
import { localPath, localStorageMode } from "@/lib/r2";

/** Développement sans R2 uniquement : sert les fichiers stockés sur le disque. */
export const GET = route(async (req: Request) => {
  if (!localStorageMode()) throw new HttpError(404, "Introuvable");
  await requireRole("OWNER", "TENANT");
  const url = new URL(req.url);
  const key = url.searchParams.get("key") ?? "";
  const name = url.searchParams.get("name");
  let body: Buffer;
  try {
    body = await readFile(localPath(key));
  } catch {
    throw new HttpError(404, "Fichier introuvable");
  }
  const type = key.endsWith(".pdf") ? "application/pdf" : key.endsWith(".jpg") ? "image/jpeg" : "application/octet-stream";
  return new Response(new Uint8Array(body), {
    headers: { "content-type": type, ...(name ? { "content-disposition": `attachment; filename="${name.replace(/"/g, "")}"` } : {}) },
  });
});
