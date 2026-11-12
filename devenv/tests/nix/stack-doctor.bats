setup_file() {
  cd "$BATS_TEST_DIRNAME/../../.."
  command -v devenv >/dev/null || skip "devenv is not on PATH"
  export SECRETSPEC_REASON="devenv bats: pin the stack-doctor postgres version check"
  devenv --quiet --refresh-eval-cache eval scripts.stack-doctor.exec services.postgres.package.version | python3 -c '
import json, sys
doc = json.load(sys.stdin)
open(sys.argv[1], "w").write(doc["scripts.stack-doctor.exec"])
open(sys.argv[2], "w").write(doc["services.postgres.package.version"].split(".")[0])
' "$BATS_FILE_TMPDIR/doctor.sh" "$BATS_FILE_TMPDIR/pinned"
  sed -n '/^check_pg_version() {$/,/^}$/p' "$BATS_FILE_TMPDIR/doctor.sh" >"$BATS_FILE_TMPDIR/check.sh"
}

setup() {
  PINNED=$(cat "$BATS_FILE_TMPDIR/pinned")
  export PGDATA="$BATS_TEST_TMPDIR/postgres"
  mkdir -p "$PGDATA"
}

pg_check() {
  run bash -c '. "$1"; fail=0; check_pg_version; echo "fail=$fail"' _ "$BATS_FILE_TMPDIR/check.sh"
}

@test "the doctor gate and report both run the postgres version check" {
  [ -s "$BATS_FILE_TMPDIR/check.sh" ]
  [ "$(grep -c '^ *check_pg_version$' "$BATS_FILE_TMPDIR/doctor.sh")" -eq 2 ]
}

@test "a data dir from an older major names both versions and blocks" {
  printf '16\n' >"$PGDATA/PG_VERSION"
  pg_check
  [ "$status" -eq 0 ]
  [[ "$output" == *"postgres data dir is version 16; pinned $PINNED — move it aside"* ]]
  [[ "$output" == *"task local:reset"* ]]
  [[ "$output" == *"fail=1"* ]]
}

@test "a data dir at the pinned major passes silently" {
  printf '%s\n' "$PINNED" >"$PGDATA/PG_VERSION"
  pg_check
  [ "$status" -eq 0 ]
  [ "$output" = "fail=0" ]
}

@test "no data dir yet is not a fault" {
  pg_check
  [ "$status" -eq 0 ]
  [ "$output" = "fail=0" ]
}
