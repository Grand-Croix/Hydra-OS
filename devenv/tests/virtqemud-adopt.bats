setup() {
  cd "$BATS_TEST_DIRNAME/../.."
  . devenv/lib/bats-helpers.bash
  TMP=$(mktemp -d)
  mkdir -p "$TMP/home"
  mock_bin virtqemud '
echo "spawned $*" >> "$TMPLOG"
echo $$ > "$TMPMARKER"
exec sleep 3600'
  mock_bin pgrep '
case "$*" in
*irtqemud*--timeout*)
  [ -f "$TMPMARKER" ] || exit 1
  pid="$(cat "$TMPMARKER")"
  kill -0 "$pid" 2>/dev/null || exit 1
  echo "$pid"
  ;;
*) exit 1 ;;
esac'
  export TMPLOG="$TMP/log" TMPMARKER="$TMP/daemon.pid" HOME="$TMP/home" VIRTQEMUD_ADOPT_POLL=0.2
}

teardown() {
  if [ -f "$TMP/daemon.pid" ]; then
    kill "$(cat "$TMP/daemon.pid")" 2>/dev/null || true
  fi
  rm -rf "$TMP"
}

start_transient_daemon() {
  sleep 60 </dev/null >/dev/null 2>&1 &
  echo $! > "$TMPMARKER"
}

@test "wrapper spawns virtqemud --timeout 0 when no daemon is live" {
  bash devenv/lib/virtqemud-wrapper.sh &
  sleep 1
  run grep -c 'spawned --timeout 0' "$TMPLOG"
  [ "$output" = 1 ]
}

@test "wrapper adopts a live daemon without a second spawn" {
  bash devenv/lib/virtqemud-wrapper.sh &
  sleep 1
  bash devenv/lib/virtqemud-wrapper.sh &
  HOLDER=$!
  sleep 1
  run grep -c spawned "$TMPLOG"
  [ "$output" = 1 ]
  kill "$HOLDER" 2>/dev/null || true
}

@test "adopt probe pattern cannot match a sibling wrapper's own pgrep argv" {
  run bash -c 'echo "pgrep -f [v]irtqemud --timeout[= ]" | grep -E "[v]irtqemud --timeout[= ]"'
  [ "$status" -eq 1 ]
  run bash -c 'echo "virtqemud --timeout 0" | grep -E "[v]irtqemud --timeout[= ]"'
  [ "$status" -eq 0 ]
}

@test "wrapper adopts a live transient daemon and keeps holding" {
  start_transient_daemon
  run timeout 2 bash devenv/lib/virtqemud-wrapper.sh
  [ "$status" -eq 124 ]
  [[ "$output" == *"adopting"*"holds until that daemon exits"* ]]
  [ ! -f "$TMPLOG" ]
}

@test "wrapper spawns exactly once after the adopted transient daemon exits" {
  start_transient_daemon
  bash devenv/lib/virtqemud-wrapper.sh > "$TMP/out" 2>&1 &
  sleep 1
  [ ! -f "$TMPLOG" ]
  kill "$(cat "$TMPMARKER")"
  sleep 1.5
  run grep -c 'spawned --timeout 0' "$TMPLOG"
  [ "$output" = 1 ]
  grep -q 'adopted virtqemud exited' "$TMP/out"
}

@test "holder takes over when the adopted permanent daemon exits" {
  bash devenv/lib/virtqemud-wrapper.sh &
  sleep 1
  FIRST="$(cat "$TMPMARKER")"
  bash devenv/lib/virtqemud-wrapper.sh &
  sleep 1
  kill "$FIRST"
  sleep 1.5
  run grep -c 'spawned --timeout 0' "$TMPLOG"
  [ "$output" = 2 ]
  [ "$(cat "$TMPMARKER")" != "$FIRST" ]
}

@test "readiness probe accepts a daemon of any timeout and rejects a --daemon orphan" {
  pattern="$(sed -n "s/.*exec = \"pgrep -f '\(.*\)'\";.*/\1/p" devenv/modules/fleet.nix)"
  [ -n "$pattern" ]
  grep -qF "pgrep -f '$pattern'" devenv/lib/virtqemud-wrapper.sh
  echo "virtqemud --timeout=120" | grep -qE "$pattern"
  echo "virtqemud --timeout 0" | grep -qE "$pattern"
  ! echo "virtqemud --daemon" | grep -qE "$pattern"
  ! echo "pgrep -f $pattern" | grep -qE "$pattern"
}
