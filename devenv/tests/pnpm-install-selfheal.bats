setup() {
  cd "$BATS_TEST_DIRNAME/../.."
  . devenv/lib/bats-helpers.bash
  ROOT="$PWD"
  FIXTURE="$BATS_TEST_TMPDIR/repo"
  export PNPM_LOG="$BATS_TEST_TMPDIR/pnpm.log"
  export TMPDIR="$BATS_TEST_TMPDIR"
  mkdir -p "$FIXTURE"
  : >"$PNPM_LOG"
  printf '{"name":"fixture"}\n' >"$FIXTURE/package.json"
  printf 'lockfileVersion: 9.0\n' >"$FIXTURE/pnpm-lock.yaml"
  touch -t 202001010000 "$FIXTURE/pnpm-lock.yaml"
  mock_bin node 'exit 1'
  mock_pnpm 0
}

mock_pnpm() { # <install-exit-code>
  local body
  body=$(
    cat <<STUB
if [ "\$1" = "--version" ]; then echo 0.0.0; exit 0; fi
printf '%s\n' "\$*" >>"\$PNPM_LOG"
if [ "$1" != 0 ]; then echo "gyp ERR! build error"; fi
exit $1
STUB
  )
  mock_bin pnpm "$body"
}

mock_find_purge_failure() {
  local body real
  real=$(command -v find)
  body=$(
    cat <<STUB
case " \$* " in
*" -prune "*)
  echo "rm: cannot remove './node_modules': Directory not empty" >&2
  exit 1
  ;;
esac
exec $real "\$@"
STUB
  )
  mock_bin find "$body"
}

fresh_modules_dir() {
  mkdir -p "$FIXTURE/node_modules"
  printf 'hoistPattern:\n' >"$FIXTURE/node_modules/.modules.yaml"
}

linked_turbo() {
  mkdir -p "$FIXTURE/node_modules/.bin"
  printf 'exit 0\n' >"$FIXTURE/node_modules/.bin/turbo"
  chmod +x "$FIXTURE/node_modules/.bin/turbo"
}

install_run() {
  run bash -c 'cd "$1" && bash "$2/devenv/scripts/hydraos-pnpm-install.sh"' _ "$FIXTURE" "$ROOT"
}

pnpm_install_calls() {
  grep -c '^install' "$PNPM_LOG" || true
}

@test "a fresh .modules.yaml over an unlinked tree does not count as up to date" {
  fresh_modules_dir
  install_run
  [ "$status" -eq 0 ]
  [[ "$output" != *"node_modules up-to-date; skipping install"* ]]
  [ "$(pnpm_install_calls)" -eq 1 ]
}

@test "a fresh .modules.yaml over a linked tree does skip the install" {
  fresh_modules_dir
  linked_turbo
  install_run
  [ "$status" -eq 0 ]
  [[ "$output" == *"node_modules up-to-date; skipping install"* ]]
  [ "$(pnpm_install_calls)" -eq 0 ]
}

@test "a lockfile newer than .modules.yaml still forces an install with turbo linked" {
  fresh_modules_dir
  linked_turbo
  touch "$FIXTURE/pnpm-lock.yaml"
  install_run
  [ "$status" -eq 0 ]
  [[ "$output" != *"node_modules up-to-date; skipping install"* ]]
  [ "$(pnpm_install_calls)" -eq 1 ]
}

@test "a purge that cannot remove node_modules fails loudly and does not reinstall" {
  mock_pnpm 1
  mock_find_purge_failure
  mkdir -p "$FIXTURE/node_modules"
  install_run
  [ "$status" -ne 0 ]
  [[ "$output" == *"could not purge node_modules"* ]]
  [ "$(pnpm_install_calls)" -eq 1 ]
}

mock_pnpm_logging_version() {
  mock_bin node 'echo 11.21.0'
  mock_bin pnpm 'printf "%s\n" "$*" >>"$PNPM_LOG"; if [ "$1" = --version ]; then echo 0.0.0; fi; exit 0'
}

@test "a current node_modules skips the install without asking pnpm its version" {
  mock_pnpm_logging_version
  fresh_modules_dir
  linked_turbo
  install_run
  [ "$status" -eq 0 ]
  [[ "$output" == *"node_modules up-to-date; skipping install"* ]]
  [ "$(grep -c -- '--version' "$PNPM_LOG" || true)" -eq 0 ]
}

@test "a pnpm version skew still refuses an install that must run" {
  mock_pnpm_logging_version
  install_run
  [ "$status" -eq 1 ]
  [[ "$output" == *"this checkout pins pnpm 11.21.0, your shell has 0.0.0"* ]]
  [ "$(pnpm_install_calls)" -eq 0 ]
}

older_modules_dir() {
  fresh_modules_dir
  touch -t 202101010000 "$FIXTURE/node_modules/.modules.yaml"
}

@test "a built package.json under dist does not force an install" {
  older_modules_dir
  linked_turbo
  mkdir -p "$FIXTURE/packages/database/dist"
  printf '{"type":"commonjs"}\n' >"$FIXTURE/packages/database/dist/package.json"
  install_run
  [ "$status" -eq 0 ]
  [[ "$output" == *"node_modules up-to-date; skipping install"* ]]
  [ "$(pnpm_install_calls)" -eq 0 ]
}

@test "a workspace member package.json newer than .modules.yaml forces an install" {
  older_modules_dir
  linked_turbo
  mkdir -p "$FIXTURE/packages/plugins/example"
  printf '{"name":"example"}\n' >"$FIXTURE/packages/plugins/example/package.json"
  install_run
  [ "$status" -eq 0 ]
  [[ "$output" != *"node_modules up-to-date; skipping install"* ]]
  [ "$(pnpm_install_calls)" -eq 1 ]
}

workspace_member_manifests() {
  awk '/^packages:/ { on = 1; next }
    on && /^[[:space:]]*-/ { sub(/^[[:space:]]*-[[:space:]]*/, ""); gsub(/['"'"'"[:space:]]/, ""); print $0 "/package.json"; next }
    on { exit }' "$ROOT/pnpm-workspace.yaml" | sort
}

probe_manifests() {
  grep -E '^[[:space:]]*newer_pkg=\$\(find ' "$ROOT/devenv/scripts/hydraos-pnpm-install.sh" |
    grep -oE '[^[:space:](]+/package\.json' | sort
}

@test "the install-skip probe globs match the pnpm-workspace.yaml members" {
  [ -n "$(workspace_member_manifests)" ]
  [ "$(probe_manifests)" = "$(workspace_member_manifests)" ]
}

turbo_env_globs() {
  awk '/"globalDependencies":/ { on = 1; next }
    on && /\]/ { exit }
    on { gsub(/[",[:space:]]/, ""); print }' "$ROOT/turbo.json" | sort
}

@test "the turbo global env globs match the pnpm-workspace.yaml members" {
  expected="$({
    echo '.env.*local'
    workspace_member_manifests | sed 's|/package\.json$|/.env.*local|'
  } | sort)"
  [ "$(turbo_env_globs | wc -l)" -gt 1 ]
  [ "$(turbo_env_globs)" = "$expected" ]
}

@test "a purge that succeeds still retries the install once" {
  mock_pnpm 1
  mkdir -p "$FIXTURE/node_modules"
  install_run
  [ "$status" -ne 0 ]
  [[ "$output" != *"could not purge node_modules"* ]]
  [ "$(pnpm_install_calls)" -eq 2 ]
}
