setup() {
  cd "$BATS_TEST_DIRNAME/../.."
  . devenv/lib/bats-helpers.bash
  TMP=$(mktemp -d)
  OWN="$TMP/own"
  SIB="$TMP/sib"
  mkdir -p "$OWN" "$SIB"
  NODE=/nix/store/eeeeeeee-nodejs-24.11.1/bin/node
  PC=/nix/store/cccccccc-process-compose-1.64.1/bin/process-compose
  cat >"$TMP/proctable" <<EOF
999900|$PC|1|$PC -f process-compose.yaml|$OWN
999301|$NODE|1|$NODE --watch apps/bridge/dist/main.js|$OWN|999301
999302|$NODE|999301|$NODE apps/bridge/dist/main.js|$OWN|999301
999311|$NODE|1|$NODE apps/bridge/dist/main.js|$OWN
999321|$NODE|999900|$NODE --watch apps/bridge/dist/main.js|$OWN|999321
999322|$NODE|999321|$NODE apps/bridge/dist/main.js|$OWN|999321
999331|$NODE|1|$NODE apps/bridge/dist/main.js|$SIB
999341|/usr/bin/python3|1|/usr/bin/python3 -m http.server 9082|/tmp
EOF
  proc_table "$TMP/proctable"
  mock_bin lsof "$(
    cat <<'STUB'
case "$*" in
*-iTCP:*)
  port=$(printf '%s' "$*" | sed -n 's/.*-iTCP:\([0-9][0-9]*\).*/\1/p')
  for kv in ${PORTMAP:-}; do
    [ "${kv%%=*}" = "$port" ] || continue
    printf '%s\n' "${kv#*=}"
    exit 0
  done
  exit 1
  ;;
*-d*cwd*)
  awk -F'|' -v pid="$3" '$1 == pid && $5 != "" { print "p" $1; print "n" $5; hit = 1 } END { exit hit ? 0 : 1 }' "$PROCTABLE"
  ;;
*) exit 1 ;;
esac
STUB
  )"
  export REAP_LSOF="$BATS_TEST_TMPDIR/mock-bin/lsof"
  export PORTMAP="" KILLLOG="$TMP/killed" SURVIVE=""
}

teardown() {
  rm -rf "$TMP"
}

guard() { # <port>...
  run bash -c '
    . devenv/lib/spoke-guard.sh
    kill_group() {
      printf "%s\n" "$1" >>"$KILLLOG"
      [ -n "$SURVIVE" ] || PORTMAP=$(printf "%s\n" $PORTMAP | grep -v "=$1\$" | tr "\n" " ")
    }
    spoke_port_guard "$@" && printf started
  ' _ "$OWN" "$@"
}

@test "free spoke ports pass" {
  guard 8000 9082
  [ "$status" -eq 0 ]
  [ "$output" = started ]
  [ ! -e "$KILLLOG" ]
}

@test "an orphaned bridge of this checkout on the spoke port is ended by process group and the start continues" {
  export PORTMAP="8000=999311 9082=999311"
  guard 8000 9082
  [ "$status" -eq 0 ]
  [[ "$output" == *"spoke: port 8000 held by an orphaned bridge of this checkout (PID 999311, group 999311) — ending it"* ]]
  [[ "$output" == *started ]]
  [ "$(cat "$KILLLOG")" = 999311 ]
}

@test "a --watch orphan whose listener's parent is not PID 1 is reaped" {
  export PORTMAP="8000=999302 9082=999302"
  guard 8000 9082
  [ "$status" -eq 0 ]
  [[ "$output" == *"(PID 999302, group 999301) — ending it"* ]]
  [[ "$output" == *started ]]
  [ "$(cat "$KILLLOG")" = 999302 ]
}

@test "a supervised bridge on the spoke port stops the start with its pid and command" {
  export PORTMAP="8000=999322"
  guard 8000 9082
  [ "$status" -eq 1 ]
  [[ "$output" == *"✗ spoke: port 8000 is held by PID 999322 — $NODE apps/bridge/dist/main.js"* ]]
  [[ "$output" != *started* ]]
  [ ! -e "$KILLLOG" ]
}

@test "a sibling checkout's orphaned bridge stops the start" {
  export PORTMAP="8000=999331"
  guard 8000 9082
  [ "$status" -eq 1 ]
  [[ "$output" == *"✗ spoke: port 8000 is held by PID 999331"* ]]
  [ ! -e "$KILLLOG" ]
}

@test "a foreign program on the gRPC port stops the start" {
  export PORTMAP="9082=999341"
  guard 8000 9082
  [ "$status" -eq 1 ]
  [[ "$output" == *"✗ spoke: port 9082 is held by PID 999341 — /usr/bin/python3 -m http.server 9082"* ]]
  [ ! -e "$KILLLOG" ]
}

@test "a holder that survives the group kill stops the start" {
  export PORTMAP="8000=999311" SURVIVE=1
  guard 8000 9082
  [ "$status" -eq 1 ]
  [[ "$output" == *"ending it"* ]]
  [[ "$output" == *"✗ spoke: port 8000 is held by PID 999311"* ]]
  [ "$(cat "$KILLLOG")" = 999311 ]
}

@test "BROKK_NO_REAP=1 leaves an orphaned bridge of this checkout in place and stops the start" {
  export PORTMAP="8000=999311 9082=999311" BROKK_NO_REAP=1
  guard 8000 9082
  [ "$status" -eq 1 ]
  [[ "$output" == *"✗ spoke: port 8000 held by an orphaned bridge (PID 999311, group 999311) — BROKK_NO_REAP=1, not reaping"* ]]
  [[ "$output" == *"$NODE apps/bridge/dist/main.js (running since "* ]]
  [[ "$output" == *"reap it:  kill -TERM -- -999311"* ]]
  [[ "$output" != *"ending it"* ]]
  [[ "$output" != *started* ]]
  [ ! -e "$KILLLOG" ]
}
