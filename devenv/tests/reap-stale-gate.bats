
setup() {
  cd "$BATS_TEST_DIRNAME/../.."
  . devenv/lib/bats-helpers.bash
  TMP=$(mktemp -d)
  export DEVENV_RUNTIME="$TMP/devenv-self" REAPLOG="$TMP/reaped"
  mkdir -p "$DEVENV_RUNTIME" "$TMP/devenv-sib-live" "$TMP/devenv-sib-dead"
  unix_socket "$TMP/devenv-sib-live/pc.sock"
  unix_socket "$TMP/devenv-sib-dead/pc.sock"
  touch "$TMP/devenv-self/pc.sock"
  mock_bin process-compose '
case "$*" in
*sib-live*process\ list*) exit 0 ;;
*) exit 1 ;;
esac'

  OWN="$TMP/own"
  SIB="$TMP/sib"
  REDIS=/nix/store/aaaaaaaa-redis-7.2.11/bin/redis-server
  PG=/nix/store/bbbbbbbb-postgresql-16.10/bin/postgres
  PC=/nix/store/cccccccc-process-compose-1.64.1/bin/process-compose
  NODE=/nix/store/eeeeeeee-nodejs-24.11.1/bin/node
  cat > "$TMP/proctable" <<EOF
999101|$REDIS 127.0.0.1:20515|1|$REDIS 127.0.0.1:20515|$OWN/.devenv/state/redis
999102|$REDIS 127.0.0.1:6379|999900|$REDIS 127.0.0.1:6379|$OWN/.devenv/state/redis
999103|$PG|1|$PG|$SIB/.devenv/state/postgres
999104|/nix/store/dddddddd-bash-5.2/bin/bash|1|/bin/sh -c $REDIS --port 1|$OWN/.devenv/state/redis
999900|$PC|1|$PC -f process-compose.yaml|$OWN
999201|node|1|node $OWN/apps/api/dist/main|$OWN/apps/api
999202|node|1|node $OWN/.worktrees/sibling/apps/api/dist/main|$OWN/.worktrees/sibling/apps/api
999203|node|1|node $SIB/apps/api/dist/main|$SIB/apps/api
4242|virtqemud|1|virtqemud --timeout 0|
EOF
  proc_table "$TMP/proctable"
}

make_nested_worktree() {
  export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null
  unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_OBJECT_DIRECTORY
  git init -q -b main "$OWN"
  git -C "$OWN" -c user.email=t@example.com -c user.name=t commit -q --allow-empty -m init
  git -C "$OWN" worktree add -q --detach "$OWN/.worktrees/sibling"
  mkdir -p "$OWN/apps/api" "$OWN/.worktrees/sibling/apps/api"
}

teardown() {
  rm -rf "$TMP"
}

reaper() { # <function> [args...]
  run bash -c '. devenv/lib/reap-stale.sh; "$@"' _ "$@"
}

reaper_logging() { # <function> [args...]
  run env REAPLOG="$REAPLOG" \
    bash -c '. devenv/lib/reap-stale.sh; reap() { printf "%s\n" "$1" >>"$REAPLOG"; }; "$@"' _ "$@"
}

run_daemon_gate() {
  reaper_logging reap_session_virtqemud
}

run_datastore_gate() { # <post-down>
  reaper_logging reap_datastores "$1" "$OWN"
}

run_orphan_gate() { # <post-down>
  reaper_logging reap_orphan_builds "$1" "$OWN" "$OWN"
}

watch_orphan_rows() {
  cat >> "$TMP/proctable" <<EOF
999301|$NODE|1|$NODE --watch apps/zctrl/dist/main.js|$OWN|999301
999302|$NODE|999301|$NODE apps/zctrl/dist/main.js|$OWN|999301
EOF
}

@test "sourcing the reaper does not parse argv, reap, or exit the caller" {
  run bash -c '. devenv/lib/reap-stale.sh --bogus; printf alive'
  [ "$status" -eq 0 ]
  [ "$output" = alive ]
}

@test "live sibling stack spares the shared daemon" {
  run_daemon_gate
  [ "$status" -eq 0 ]
  [ ! -f "$REAPLOG" ]
}

@test "no live sibling reaps the shared daemon" {
  rm -rf "$TMP/devenv-sib-live"
  run_daemon_gate
  [ "$status" -eq 0 ]
  [ "$(cat "$REAPLOG")" = 4242 ]
}

@test "non-socket pc.sock entries are not treated as live" {
  rm "$TMP/devenv-sib-live/pc.sock"
  touch "$TMP/devenv-sib-live/pc.sock"
  run_daemon_gate
  [ "$status" -eq 0 ]
  [ "$(cat "$REAPLOG")" = 4242 ]
}

@test "supervisor exemption matches a full-path process-compose ancestor" {
  reaper pc_ancestored 999102
  [ "$status" -eq 0 ]
}

@test "supervisor exemption declines a pid reparented to init" {
  reaper pc_ancestored 999101
  [ "$status" -eq 1 ]
}

@test "supervisor exemption declines a --watch orphan whose listener's parent is not init" {
  watch_orphan_rows
  reaper pc_ancestored 999302
  [ "$status" -eq 1 ]
}

@test "proc_cwd resolves a cwd without /proc" {
  reaper proc_cwd 999101
  [ "$status" -eq 0 ]
  [ "$output" = "$OWN/.devenv/state/redis" ]
}

@test "proc_cwd prefers the nix-pinned lsof over the ambient one" {
  printf '#!/bin/sh\necho n/pinned/cwd\n' > "$TMP/pinned-lsof"
  chmod +x "$TMP/pinned-lsof"
  export REAP_LSOF="$TMP/pinned-lsof"
  reaper proc_cwd 999999
  [ "$status" -eq 0 ]
  [ "$output" = /pinned/cwd ]
}

@test "the stack-reap wrapper exports the pinned lsof" {
  run grep -F 'export REAP_LSOF="${pkgs.lsof}/bin/lsof"' devenv.nix
  [ "$status" -eq 0 ]
}

@test "proc_cwd yields nothing for an unknown pid" {
  reaper proc_cwd 999999
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "proc_binary strips the store path and the process title" {
  reaper proc_binary 999101
  [ "$status" -eq 0 ]
  [ "$output" = redis-server ]
}

@test "cwd_owned_by declines a strict-prefix sibling checkout" {
  reaper cwd_owned_by "$TMP/own-backup/apps/api" "$OWN"
  [ "$status" -eq 1 ]
}

@test "datastore ownership is one predicate the classifier and the reaper both call" {
  reaper datastore_owned_by "$REDIS 127.0.0.1:6379" "$OWN/.devenv/state/redis" "$OWN"
  [ "$status" -eq 0 ]
  reaper datastore_owned_by "$PG -D $OWN/.devenv/state/postgres" "" "$OWN"
  [ "$status" -eq 0 ]
  reaper datastore_owned_by "$PG" "$SIB/.devenv/state/postgres" "$OWN"
  [ "$status" -ne 0 ]
  reaper datastore_owned_by "/opt/homebrew/bin/postgres" "/opt/homebrew/var" "$OWN"
  [ "$status" -ne 0 ]
  run grep -c '\.devenv"\*' devenv/lib/port-guard.sh
  [ "$output" -eq 0 ]
}

@test "datastore matcher reaps this checkout's orphan only" {
  run_datastore_gate 0
  [ "$status" -eq 0 ]
  [ "$(cat "$REAPLOG")" = 999101 ]
}

@test "post-down datastore matcher drops the supervisor exemption but keeps containment" {
  run_datastore_gate 1
  [ "$status" -eq 0 ]
  [ "$(cat "$REAPLOG")" = "999101
999102" ]
}

@test "post-down containment spares a nested worktree stack's hub build" {
  make_nested_worktree
  run_orphan_gate 1
  [ "$status" -eq 0 ]
  [ "$(cat "$REAPLOG")" = 999201 ]
}

@test "default containment spares a nested worktree and a foreign checkout's hub build" {
  make_nested_worktree
  run_orphan_gate 0
  [ "$status" -eq 0 ]
  [ "$(cat "$REAPLOG")" = 999201 ]
}

@test "the absolute-form fast path claims the moved spoke build in apps/zctrl" {
  cat >> "$TMP/proctable" <<EOF
999208|node|1|node $OWN/apps/zctrl/dist/main|$OWN/apps/zctrl
EOF
  proc_table "$TMP/proctable"
  reaper hub_spoke_build 999208 "$OWN"
  [ "$status" -eq 0 ]
}

@test "reaps an orphan whose comm is a full nix store node path" {
  make_nested_worktree
  mkdir -p "$OWN/apps/zctrl"
  printf '%s\n' "999204|$NODE|1|$NODE $OWN/apps/zctrl/dist/main.js|$OWN/apps/zctrl" >>"$TMP/proctable"
  run_orphan_gate 0
  [ "$status" -eq 0 ]
  [ "$(cat "$REAPLOG")" = "$(printf '999201\n999204')" ]
}

start_prod_orphan_rows() {
  cat >> "$TMP/proctable" <<EOF
999205|MainThread|1|node dist/main|$OWN/apps/api
999206|node|1|node dist/main|$SIB/apps/api
999207|node|1|node dist/main|$OWN/tools
EOF
}

@test "the build matcher claims a start:prod orphan whose argv is a relative dist/main" {
  start_prod_orphan_rows
  reaper hub_spoke_build 999205 "$OWN"
  [ "$status" -eq 0 ]
}

@test "the build matcher spares a relative dist/main outside this checkout's app dirs" {
  start_prod_orphan_rows
  reaper hub_spoke_build 999206 "$OWN"
  [ "$status" -eq 1 ]
  reaper hub_spoke_build 999207 "$OWN"
  [ "$status" -eq 1 ]
  reaper hub_spoke_build 999205 ""
  [ "$status" -eq 1 ]
}

@test "reaps a start:prod orphan whose argv is a relative dist/main" {
  make_nested_worktree
  start_prod_orphan_rows
  run_orphan_gate 0
  [ "$status" -eq 0 ]
  [ "$(cat "$REAPLOG")" = "$(printf '999201\n999205')" ]
}

@test "the task up port preflight classifies a squatter with the shared build matcher" {
  run grep -cF 'pc_ancestored "$pid" && hub_spoke_build "$pid" "$repo"' devenv/modules/polyrepo.nix
  [ "$output" -eq 1 ]
}

@test "the bridge-orphan matcher claims a --watch orphan's listener whose parent is not PID 1" {
  watch_orphan_rows
  reaper bridge_orphan 999302 "$OWN"
  [ "$status" -eq 0 ]
}

@test "the bridge-orphan matcher spares a supervised bridge" {
  cat >> "$TMP/proctable" <<EOF
999311|$NODE|999900|$NODE --watch apps/zctrl/dist/main.js|$OWN|999311
999312|$NODE|999311|$NODE apps/zctrl/dist/main.js|$OWN|999311
EOF
  reaper bridge_orphan 999311 "$OWN"
  [ "$status" -eq 1 ]
  reaper bridge_orphan 999312 "$OWN"
  [ "$status" -eq 1 ]
}

@test "the bridge-orphan matcher spares a sibling checkout's orphan" {
  cat >> "$TMP/proctable" <<EOF
999321|$NODE|1|$NODE --watch apps/zctrl/dist/main.js|$SIB|999321
999322|$NODE|999321|$NODE apps/zctrl/dist/main.js|$SIB|999321
EOF
  reaper bridge_orphan 999322 "$OWN"
  [ "$status" -eq 1 ]
}

@test "reap_stale_main reports no stragglers and exits 0" {
  run bash -c '
    . devenv/lib/reap-stale.sh
    reap_orphan_builds() { :; }
    reap_datastores() { :; }
    reap_session_virtqemud() { :; }
    reap_stale_main
  '
  [ "$status" -eq 0 ]
  [[ "$output" == *"no brokkr stragglers"* ]]
}

@test "reap_stale_main --check reports the straggler, exits 1, and kills nothing" {
  run bash -c '
    . devenv/lib/reap-stale.sh
    kill_pid() { echo "KILLED"; return 0; }
    reap_orphan_builds() { reap 999999 "fake straggler"; }
    reap_datastores() { :; }
    reap_session_virtqemud() { :; }
    reap_stale_main --check
  '
  [ "$status" -eq 1 ]
  [[ "$output" == *"straggler(s) present"* ]]
  [[ "$output" != *KILLED* ]]
}

@test "reap_stale_main reaps every straggler and exits 0" {
  run bash -c '
    . devenv/lib/reap-stale.sh
    kill_pid() { return 0; }
    reap_orphan_builds() { reap 999999 "fake straggler"; }
    reap_datastores() { :; }
    reap_session_virtqemud() { :; }
    reap_stale_main
  '
  [ "$status" -eq 0 ]
  [[ "$output" == *"reaped 1 straggler"* ]]
}

@test "reap_stale_main exits 1 when a straggler survives the kill" {
  run bash -c '
    . devenv/lib/reap-stale.sh
    kill_pid() { return 1; }
    reap_orphan_builds() { reap 999999 "fake straggler"; }
    reap_datastores() { :; }
    reap_session_virtqemud() { :; }
    reap_stale_main
  '
  [ "$status" -eq 1 ]
  [[ "$output" == *"reaped 0/1"* ]]
}

@test "reap_stale_main rejects an unknown mode with exit 2" {
  run bash -c '. devenv/lib/reap-stale.sh; reap_stale_main --bogus'
  [ "$status" -eq 2 ]
  [[ "$output" == *"unknown mode"* ]]
}
