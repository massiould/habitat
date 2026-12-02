import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { beforeEach, expect, test, vi } from "vitest";
import { resetDb } from "./helpers";
import { as, makeAccount } from "./fixtures";
import { db } from "@/lib/db";

vi.mock("@/lib/session", async () => {
  const { session } = await import("./session-state");
  return { getSession: async () => session };
});

import { GET } from "@/app/api/dev-files/route";

beforeEach(resetDb);

const get = (key: string) => GET(new Request(`http://x/api/dev-files?key=${encodeURIComponent(key)}`));

test("dev-files : seuls les fichiers de son compte sont servis", async () => {
  const a = await makeAccount("A");
  const b = await makeAccount("B");
  const keyA = `accounts/${a.accountId}/leases/${a.lease.id}/t.pdf`;
  const oldB = `receipts/${b.lease.id}/old.pdf`;
  const dir = path.join(process.cwd(), "private", "local-r2");
  for (const k of [keyA, oldB]) {
    await mkdir(path.dirname(path.join(dir, k)), { recursive: true });
    await writeFile(path.join(dir, k), "%PDF");
  }
  try {
    as(a.owner);
    expect((await get(keyA)).status).toBe(200);
    expect((await get(oldB)).status).toBe(404);
    as(b.owner);
    expect((await get(keyA)).status).toBe(404);
    expect((await get(oldB)).status).toBe(200);
    as(a.tenant);
    expect((await get(keyA)).status).toBe(200);
    expect((await get(oldB)).status).toBe(404);
  } finally {
    await rm(path.join(dir, "accounts", a.accountId), { recursive: true, force: true });
    await rm(path.join(dir, "receipts", b.lease.id), { recursive: true, force: true });
  }
});

test("dev-files : une annexe sans bien (propertyId null) n'est plus lisible", async () => {
  const a = await makeAccount("A");
  const key = `annexes/orpheline-${a.accountId}.pdf`;
  const dir = path.join(process.cwd(), "private", "local-r2");
  await db.annex.create({ data: { title: "Orpheline", position: 1, r2Key: key, propertyId: null } });
  await mkdir(path.dirname(path.join(dir, key)), { recursive: true });
  await writeFile(path.join(dir, key), "%PDF");
  try {
    as(a.owner);
    expect((await get(key)).status).toBe(404);
    as(a.tenant);
    expect((await get(key)).status).toBe(404);
  } finally {
    await rm(path.join(dir, key), { force: true });
  }
});
