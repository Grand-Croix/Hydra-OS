#!/usr/bin/env bash
# Generator-driven sim seed (run by the sim:seed devenv task). Run sql-seed/*.py generators →
# _generated/*.sql, then apply the GENERATED SQL in numeric order, then import the OS-layer catalog
# with the hub's own seed-from-manifest. The static notify triggers
# (sql-seed/20-*.sql) are owned by the pre-hub sql-seed:notify task — re-applying them here too
# would fire a second, concurrent CREATE OR REPLACE FUNCTION and race that task on pg_proc.
# Waits for the Hub org bootstrap first.
set -euo pipefail
shopt -s nullglob
cd "$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")/../.." && pwd)" # sim/ — sql-seed/* globs are sim-relative
. scripts/tasks/seed-apply.sh
DSN="${HUB_DATABASE_URL:-postgresql://brokkr:password@127.0.0.1:5432/brokkr}"
# The sim org is created by the Hub admin app's better-auth bootstrap
# (the hub's main.admin.ts: SIM_ORG_ID = 00000000-…-000000000000, which writes
# the Organization + better-auth Member + Owner user). The seed only
# FK-references that org, never creates it. So wait on the SAME id the
# generators emit — sim.hydrahost_org_id / SIM_HYDRAHOST_ORG_ID — instead of a
# separate ORG_ID knob that could pass the wait while the generated SQL points
# at a different org. It's effectively fixed at all-zeros: changing it means
# changing the Hub bootstrap too, not just this env.
ORG_ID="${SIM_HYDRAHOST_ORG_ID:-00000000-0000-0000-0000-000000000000}"
GEN=sql-seed/_generated
mkdir -p "$GEN"

# 1. Wait for Hub admin bootstrap to create the org the data seed FK-references.
echo "→ waiting for Organization $ORG_ID (Hub admin bootstrap)…"
ok=
for _ in $(seq 1 80); do
  if psql "$DSN" -tAc "SELECT 1 FROM \"Organization\" WHERE id='$ORG_ID'" 2>/dev/null | grep -q 1; then
    ok=1
    break
  fi
  sleep 3
done
[ -n "$ok" ] || {
  echo "✗ org $ORG_ID not found after 240s — is the hub API (${HUB_ENDPOINT:-the hub-api process}) up?" >&2
  exit 1
}

# 2. Generate: each NN-name.py emits SQL to stdout → _generated/NN-name.sql.
for gen in $(ls sql-seed/[0-9]*.py 2>/dev/null | sort); do
  base=$(basename "$gen" .py)
  echo "  gen → $GEN/$base.sql"
  # Write to a temp file then atomically rename. $GEN is shared across every seed invoker
  # (the devenv sim:seed task + the control center's seed / fleet-rebuild ops); a plain
  # `python > file` truncates the live file in place, so an overlapping run's `psql -f`
  # could read it mid-stream and fail with "syntax error at end of input". rename never
  # truncates the live inode, so a concurrent reader always sees a complete file (old or
  # new) — both are idempotent. Also leaves the prior file intact if a generator crashes.
  tmp="$GEN/.$base.sql.tmp.$$"
  python "$gen" >"$tmp"
  mv -f "$tmp" "$GEN/$base.sql"
done
# _generated is gitignored, so a removed generator's last output would otherwise be re-applied forever.
for f in "$GEN"/*.sql; do
  [ -e "sql-seed/$(basename "$f" .sql).py" ] || {
    echo "  prune → $f (generator removed)"
    rm -f "$f"
  }
done

# 3. Apply the generated SQL in numeric order. The static sql-seed/*.sql (the notify triggers)
#    is applied separately — pre-hub — by the sql-seed:notify task; applying it here too would
#    run a second concurrent CREATE OR REPLACE FUNCTION and race on pg_proc.
for f in $(ls "$GEN"/*.sql 2>/dev/null | sort); do
  echo "  apply → $f"
  seed_apply "$DSN" "$f" || exit 1
done

# 4. OS-layer catalog: import the manifest with the hub's seed-from-manifest, then pin that build as
#    the platform default, which the hub script only sets when none exists. A READY (version, env)
#    build is immutable, so a re-run skips the import and only re-pins. An unreachable asset host
#    (manifest_fetch exit 3) must not take the task-up DAG down: keep the existing catalog and warn.
fetch_rc=0
seed_info=$(python -m local.manifest_fetch --seed-info) || fetch_rc=$?
if [ "$fetch_rc" -eq 3 ]; then
  echo "⚠ OS-layers manifest unreachable — layer catalog NOT imported; provisioning a customer OS fails until" \
    "SIM_OS_LAYERS_MANIFEST_INDEX_URL is reachable and this seed is re-run" >&2
elif [ "$fetch_rc" -ne 0 ]; then
  echo "✗ resolving the OS-layers manifest failed (exit $fetch_rc)" >&2
  exit "$fetch_rc"
else
  read -r MANIFEST_URL MANIFEST_VERSION MANIFEST_ENV <<<"$seed_info"
  build_status() {
    psql "$DSN" -v ON_ERROR_STOP=1 -tA -v ver="$MANIFEST_VERSION" -v env="$MANIFEST_ENV" <<'SQL'
SELECT status FROM "LayerBuild" WHERE version = :'ver' AND env = :'env';
SQL
  }
  if [ "$(build_status)" = READY ]; then
    echo "  layers → build $MANIFEST_VERSION ($MANIFEST_ENV) already imported"
  else
    echo "  layers → hub seed-from-manifest $MANIFEST_URL"
    # dotenv loads HUB_REPO_PATH verbatim, so expand a leading ~ / $HOME (as devenv's cdRepo does).
    hub="${HUB_REPO_PATH:-$(cd ../.. && pwd)}"
    hub="${hub/#\~/$HOME}"
    hub="${hub/#\$HOME/$HOME}"
    [ -d "$hub/apps/api" ] || {
      echo "✗ no hub checkout at $hub/apps/api (HUB_REPO_PATH)" >&2
      exit 1
    }
    # A concurrent seed importing the same build makes this one exit "Cannot re-import"; the
    # status re-check below is the verdict.
    (cd "$hub/apps/api" && DATABASE_URL="$DSN" \
      pnpm exec tsx src/scripts/layers/seed-from-manifest.ts --seed-script "--url=$MANIFEST_URL") || true
  fi
  [ "$(build_status)" = READY ] || {
    echo "✗ layer build $MANIFEST_VERSION ($MANIFEST_ENV) is not READY after seed-from-manifest" >&2
    exit 1
  }
  psql "$DSN" -v ON_ERROR_STOP=1 -q -v ver="$MANIFEST_VERSION" -v env="$MANIFEST_ENV" <<'SQL'
UPDATE "PlatformSettings" SET "defaultLayerBuildId" = b.id, "updatedAt" = NOW()
FROM (SELECT id FROM "LayerBuild" WHERE version = :'ver' AND env = :'env') b
WHERE "PlatformSettings".id = 'singleton';
SQL
  echo "  layers → default build = $MANIFEST_VERSION ($MANIFEST_ENV)"
fi
echo "✓ sql-seed:run complete"
