import { getObject, putObject } from "./r2";

export type Deps = {
  putObject: (k: string, b: Uint8Array | Buffer, t: string) => Promise<void>;
  getObject: (k: string) => Promise<Buffer>;
};
export const realDeps: Deps = { putObject, getObject };

/** Stocke le PDF signé ; il est ensuite téléchargeable depuis le site par les deux parties. */
export async function storePdf(deps: Deps, key: string, bytes: Uint8Array) {
  await deps.putObject(key, bytes, "application/pdf");
}
