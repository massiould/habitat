import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

// Développement sans R2 : les fichiers sont gardés sur le disque (private/local-r2, ignoré par git).
export const localStorageMode = () => process.env.NODE_ENV !== "production" && !process.env.R2_ACCOUNT_ID;
const LOCAL_DIR = path.join(process.cwd(), "private", "local-r2");
export function localPath(key: string): string {
  const p = path.resolve(LOCAL_DIR, key);
  if (!p.startsWith(LOCAL_DIR + path.sep)) throw new Error("Clé invalide");
  return p;
}

let client: S3Client | null = null;
function s3() {
  if (!client)
    client = new S3Client({
      region: "auto",
      endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID!, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY! },
    });
  return client;
}
const Bucket = () => process.env.R2_BUCKET!;

export async function putObject(key: string, body: Buffer | Uint8Array, contentType: string): Promise<void> {
  if (localStorageMode()) {
    await mkdir(path.dirname(localPath(key)), { recursive: true });
    return writeFile(localPath(key), body);
  }
  await s3().send(new PutObjectCommand({ Bucket: Bucket(), Key: key, Body: body, ContentType: contentType }));
}

export async function getObject(key: string): Promise<Buffer> {
  if (localStorageMode()) return readFile(localPath(key));
  const r = await s3().send(new GetObjectCommand({ Bucket: Bucket(), Key: key }));
  return Buffer.from(await r.Body!.transformToByteArray());
}

export function presignPut(key: string, contentType: string, seconds = 900): Promise<string> {
  return getSignedUrl(s3(), new PutObjectCommand({ Bucket: Bucket(), Key: key, ContentType: contentType }), { expiresIn: seconds });
}

export async function presignGet(key: string, seconds = 900, downloadName?: string): Promise<string> {
  if (localStorageMode()) {
    const base = (process.env.APP_URL || `http://localhost:${process.env.PORT ?? 3000}`).replace(/\/$/, "");
    const q = new URLSearchParams({ key, ...(downloadName ? { name: downloadName } : {}) });
    return `${base}/api/dev-files?${q}`;
  }
  return getSignedUrl(
    s3(),
    new GetObjectCommand({
      Bucket: Bucket(),
      Key: key,
      ResponseContentDisposition: downloadName ? `attachment; filename="${downloadName}"` : undefined,
    }),
    { expiresIn: seconds },
  );
}

export type Storage = { putObject: typeof putObject; getObject: typeof getObject; presignGet: typeof presignGet };
export const storage: Storage = { putObject, getObject, presignGet };
