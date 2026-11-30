setup() {
  unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_OBJECT_DIRECTORY GIT_COMMON_DIR GIT_PREFIX
  export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null
  export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t
  cd "$BATS_TEST_DIRNAME/../.."
  . devenv/lib/bats-helpers.bash
  ROOT="$PWD"
  BASH_BIN=$(command -v bash)
  FIXTURE="$BATS_TEST_TMPDIR/repo"
  export PNPM_LOG="$BATS_TEST_TMPDIR/pnpm.log"
  : >"$PNPM_LOG"
  mock_bin pnpm 'printf "%s\n" "$*" >>"$PNPM_LOG"; exit "${PNPM_EXIT:-0}"'
  mkdir -p "$FIXTURE"
  git -C "$FIXTURE" init -q -b master
  commit_in_fixture base
  BASE_SHA=$(git -C "$FIXTURE" rev-parse HEAD)
  git -C "$FIXTURE" update-ref refs/remotes/origin/master "$BASE_SHA"
}

commit_in_fixture() { # <file>
  printf '%s\n' "$1" >"$FIXTURE/$1"
  git -C "$FIXTURE" add "$1"
  git -C "$FIXTURE" -c core.hooksPath=/dev/null commit -q --no-gpg-sign -m "$1"
}

mock_install() {
  mock_bin hydraos-pnpm-install 'printf "install %s\n" "$*" >>"$PNPM_LOG"'
}

pre_push_run() {
  run "$BASH_BIN" -c 'cd "$1" && BROKKR_PRE_PUSH_NO_TTY=1 "$2" "$3/devenv/scripts/hydraos-pre-push.sh"' \
    _ "$FIXTURE" "$BASH_BIN" "$ROOT"
}

log_line() { # <n>
  sed -n "$1p" "$PNPM_LOG"
}

@test "filters typecheck and test to the branch's changes" {
  mock_install
  commit_in_fixture change
  pre_push_run
  [ "$status" -eq 0 ]
  [ "$(log_line 1)" = "install --frozen-lockfile" ]
  [ "$(log_line 2)" = "turbo run typecheck test --filter=...[$BASE_SHA...HEAD] --ui stream" ]
}

@test "uses the merge-base when origin/master moved ahead" {
  mock_install
  side=$(git -C "$FIXTURE" commit-tree --no-gpg-sign "$BASE_SHA^{tree}" -p "$BASE_SHA" -m side)
  git -C "$FIXTURE" update-ref refs/remotes/origin/master "$side"
  commit_in_fixture change
  pre_push_run
  [ "$status" -eq 0 ]
  [ "$(log_line 2)" = "turbo run typecheck test --filter=...[$BASE_SHA...HEAD] --ui stream" ]
  [[ "$(log_line 2)" != *"$side"* ]]
}

@test "checks the full graph without an origin/master merge-base" {
  mock_install
  git -C "$FIXTURE" update-ref -d refs/remotes/origin/master
  commit_in_fixture change
  pre_push_run
  [ "$status" -eq 0 ]
  [[ "$output" == *"no merge-base with origin/master"* ]]
  [ "$(log_line 2)" = "turbo run typecheck test --ui stream" ]
}

@test "fails the push when turbo fails" {
  mock_install
  commit_in_fixture change
  PNPM_EXIT=1 pre_push_run
  [ "$status" -eq 1 ]
  [[ "$(log_line 2)" == "turbo run typecheck test "* ]]
}

@test "falls back to pnpm install without hydraos-pnpm-install" {
  mock_bin git "exec $(command -v git) \"\$@\""
  commit_in_fixture change
  PATH="$BATS_TEST_TMPDIR/mock-bin:$(dirname "$BASH_BIN")" pre_push_run
  [ "$status" -eq 0 ]
  [ "$(log_line 1)" = "install --frozen-lockfile" ]
  [ "$(log_line 2)" = "turbo run typecheck test --filter=...[$BASE_SHA...HEAD] --ui stream" ]
}
