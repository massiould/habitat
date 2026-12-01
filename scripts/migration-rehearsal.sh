#!/usr/bin/env bash
# Usage : scripts/migration-rehearsal.sh <DATABASE_URL> [fichier.sql]
# Base vide attendue. Répète la migration de reprise : état « avant » + fixture, migration, vérification.
set -euo pipefail
URL="${1:?Usage : migration-rehearsal.sh <DATABASE_URL> [fichier.sql]}"
FIXTURE="${2:-private/migration-fixture.sql}"
cd "$(dirname "$0")/.."
SNAP=private/rehearsal-before.json

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/migrations"
cp prisma/schema.prisma "$TMP/schema.prisma"
cp prisma/migrations/migration_lock.toml "$TMP/migrations/"
cp -r prisma/migrations/20261127101500_init prisma/migrations/20261127160000_onboarding_initials prisma/migrations/20261201100000_rent_receipts "$TMP/migrations/"

echo "== 1. migrations jusqu'à rent_receipts"
DATABASE_URL="$URL" npx prisma migrate deploy --schema "$TMP/schema.prisma"
echo "== 2. chargement de $FIXTURE"
psql "$URL" -v ON_ERROR_STOP=1 -q -f "$FIXTURE"
echo "== 3. instantané"
DATABASE_URL="$URL" npx tsx scripts/verify-tenancy.ts --snapshot "$SNAP"
echo "== 4. toutes les migrations"
DATABASE_URL="$URL" npx prisma migrate deploy
echo "== 5. vérification"
DATABASE_URL="$URL" npx tsx scripts/verify-tenancy.ts --expect "$SNAP"
