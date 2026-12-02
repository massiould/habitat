import { execSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { PrismaClient } from "@prisma/client";
import { INVENTORY_STRUCTURE, STARTER_STRUCTURE } from "@/lib/inventory/template";
import { DESCRIPTION_KEYS, OWNER_KEYS, inventoryStructureFor } from "@/lib/property";

describe("STARTER_STRUCTURE", () => {
  test("générique : pas de parking, clés de pièce uniques, mobilier obligatoire uniquement", () => {
    const keys = STARTER_STRUCTURE.rooms.map((r) => r.key);
    expect(keys).toEqual(["entree", "sejour", "cuisine", "chambre1", "sdb", "wc"]);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).not.toContain("parking");
    expect(STARTER_STRUCTURE.rooms.some((r) => r.title.includes("{parking}"))).toBe(false);
    expect(STARTER_STRUCTURE.rooms.some((r) => /appoint/i.test(r.title))).toBe(false);
    expect(STARTER_STRUCTURE.furniture.length).toBeGreaterThan(0);
    expect(STARTER_STRUCTURE.furniture.every((f) => f.mandatory)).toBe(true);
    expect(STARTER_STRUCTURE.furniture.some((f) => /Chambre \d/.test(f.room))).toBe(false);
    expect(new Set(STARTER_STRUCTURE.furniture.map((f) => f.key)).size).toBe(STARTER_STRUCTURE.furniture.length);
    expect(STARTER_STRUCTURE.keys).not.toContain("Télécommande parking");
    expect(STARTER_STRUCTURE.meters).toEqual(INVENTORY_STRUCTURE.meters);
  });
});

describe("inventoryStructureFor", () => {
  test("bien sans modèle → STARTER_STRUCTURE", () => {
    expect(inventoryStructureFor({ inventoryTemplate: null })).toEqual(STARTER_STRUCTURE);
  });

  test("bien avec modèle → le modèle", () => {
    expect(inventoryStructureFor({ inventoryTemplate: INVENTORY_STRUCTURE })).toEqual(INVENTORY_STRUCTURE);
  });

  test("chambre : ses pièces d'abord, puis celles du modèle (parties communes)", () => {
    const p = { inventoryTemplate: null };
    const s = inventoryStructureFor(p, { label: "Chambre A", rooms: [{ key: "ch-a", title: "Chambre A", elements: ["Sol"] }] });
    expect(s.rooms[0].key).toBe("ch-a");
    expect(s.rooms.slice(1)).toEqual(STARTER_STRUCTURE.rooms);
    expect(s.meters).toEqual(STARTER_STRUCTURE.meters);
    expect(s.keys).toEqual(STARTER_STRUCTURE.keys);
    expect(s.furniture).toEqual(STARTER_STRUCTURE.furniture);
  });

  test("clés exportées", () => {
    expect(OWNER_KEYS).toEqual(["ownerName", "ownerBirth", "ownerStreet", "ownerCity", "ownerEmail", "ownerPhone", "iban"]);
    expect(DESCRIPTION_KEYS).toContain("dwellingSummary");
    expect(DESCRIPTION_KEYS).toContain("parkingNumber");
    expect(DESCRIPTION_KEYS).not.toContain("rent");
  });
});

// Répétition de la migration sur la fixture privée (absente en CI → test sauté).
const ROOT = path.resolve(__dirname, "..");
const FIXTURE = path.join(ROOT, "private/migration-fixture.sql");
const hasPsql = (() => {
  try {
    execSync("psql --version", { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();
const MIG_DB = "habitat_migtest";
const ADMIN_URL = "postgresql://habitat:pg@localhost:5544/habitat_test";
const MIG_URL = `postgresql://habitat:pg@localhost:5544/${MIG_DB}`;
const NEW_MIGRATION = "20261203090000_properties_details";

describe.skipIf(!existsSync(FIXTURE) || !hasPsql)("migration de reprise (fixture privée)", () => {
  const admin = new PrismaClient({ datasourceUrl: ADMIN_URL });
  const mig = new PrismaClient({ datasourceUrl: MIG_URL });
  const tmp = mkdtempSync(path.join(tmpdir(), "habitat-mig-"));

  afterAll(async () => {
    await mig.$disconnect();
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${MIG_DB} WITH (FORCE)`);
    await admin.$disconnect();
    rmSync(tmp, { recursive: true, force: true });
  });

  /** Déploie les migrations jusqu'à `last` (incluse) dans la base de répétition. */
  function deployUpTo(last: string) {
    const dir = path.join(tmp, last);
    mkdirSync(path.join(dir, "migrations"), { recursive: true });
    cpSync(path.join(ROOT, "prisma/schema.prisma"), path.join(dir, "schema.prisma"));
    cpSync(path.join(ROOT, "prisma/migrations/migration_lock.toml"), path.join(dir, "migrations/migration_lock.toml"));
    const all = readdirSync(path.join(ROOT, "prisma/migrations")).filter((n) => /^\d{14}_/.test(n)).sort();
    for (const m of all.filter((n) => n <= last)) cpSync(path.join(ROOT, "prisma/migrations", m), path.join(dir, "migrations", m), { recursive: true });
    execSync(`npx prisma migrate deploy --schema ${path.join(dir, "schema.prisma")}`, { cwd: ROOT, env: { ...process.env, DATABASE_URL: MIG_URL }, stdio: "ignore" });
  }

  const rows = async (table: string) =>
    (await mig.$queryRawUnsafe<{ j: unknown }[]>(`SELECT to_jsonb(t) AS j FROM "${table}" t ORDER BY to_jsonb(t)::text`)).map((r) => JSON.stringify(r.j));

  test("le bien repris reproduit le bail ; Lease et Signature inchangés ; rejouable", async () => {
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${MIG_DB} WITH (FORCE)`);
    await admin.$executeRawUnsafe(`CREATE DATABASE ${MIG_DB}`);
    deployUpTo("20261201100000_rent_receipts");
    execSync(`psql "${MIG_URL}" -v ON_ERROR_STOP=1 -q -f "${FIXTURE}"`, { stdio: "ignore" });
    deployUpTo("20261202090000_accounts_properties");

    const tables = ["Lease", "Signature", "Inventory", "Photo", "Annex", "RentReceipt", "User", "LeaseTenant"];
    const before: Record<string, string[]> = {};
    for (const t of tables) before[t] = await rows(t);
    const sigCount = before.Signature.length;

    deployUpTo(NEW_MIGRATION);

    // Lease et Signature : identiques hormis les nouvelles colonnes à leur valeur par défaut.
    const strip = (cols: Record<string, unknown>) => (s: string) => {
      const o = JSON.parse(s);
      for (const [k, v] of Object.entries(cols)) {
        expect(o[k]).toEqual(v);
        delete o[k];
      }
      return JSON.stringify(o);
    };
    const newCols: Record<string, Record<string, unknown>> = {
      Lease: { solidarity: false },
      Signature: { userId: null },
      LeaseTenant: { fullName: "", position: 0, fields: {} },
    };
    for (const t of tables) expect((await rows(t)).map(strip(newCols[t] ?? {})).sort()).toEqual([...before[t]].sort());
    expect(Number((await mig.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM "Signature" WHERE "userId" IS NULL`))[0].n)).toBe(sigCount);

    type P = { id: string; owner: Record<string, string>; description: Record<string, string>; inventoryTemplate: unknown };
    const props = await mig.$queryRawUnsafe<P[]>(`SELECT id, owner, description, "inventoryTemplate" FROM "Property" WHERE "accountId" = 'acc_legacy'`);
    const leases = await mig.$queryRawUnsafe<{ id: string; propertyId: string; conditions: Record<string, string>; ownerFields: Record<string, string> }[]>(
      `SELECT id, "propertyId", conditions, "ownerFields" FROM "Lease"`,
    );
    expect(props.length).toBe(leases.length);
    for (const l of leases) {
      const p = props.find((x) => x.id === l.propertyId)!;
      expect(p.owner.ownerName).toBe(l.conditions.ownerName ?? "");
      expect(p.owner.iban).toBe(l.ownerFields.iban ?? "");
      expect(p.description.address).toBe(l.conditions.address ?? "");
      expect(p.description.dwellingSummary).toBe(l.conditions.dwellingSummary ?? "");
      for (const k of OWNER_KEYS) expect(typeof p.owner[k]).toBe("string");
      for (const k of DESCRIPTION_KEYS) expect(typeof p.description[k]).toBe("string");
      const inv = await mig.$queryRawUnsafe<{ structure: unknown }[]>(`SELECT structure FROM "Inventory" WHERE "leaseId" = $1 ORDER BY id LIMIT 1`, l.id);
      expect(p.inventoryTemplate).toEqual(inv[0]?.structure ?? null);
    }

    // Rejouable : relancer le SQL ne change plus rien.
    const propsBefore = JSON.stringify(await mig.$queryRawUnsafe(`SELECT to_jsonb(p) AS j FROM "Property" p ORDER BY id`));
    const sql = path.join(ROOT, "prisma/migrations", NEW_MIGRATION, "migration.sql");
    // Seule la partie données (après les ALTER) est rejouée.
    execSync(`sed -n '/-- REPRISE/,$p' "${sql}" | psql "${MIG_URL}" -v ON_ERROR_STOP=1 -q`, { stdio: "ignore", shell: "/bin/bash" });
    expect(JSON.stringify(await mig.$queryRawUnsafe(`SELECT to_jsonb(p) AS j FROM "Property" p ORDER BY id`))).toBe(propsBefore);
  }, 120000);
});
