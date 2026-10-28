setup() {
  cd "$BATS_TEST_DIRNAME/../.."
  . devenv/lib/bats-helpers.bash
  export FAKE_DIR="$BATS_TEST_TMPDIR/fake"
  mkdir -p "$FAKE_DIR"
  GROUPS_FILE="$BATS_TEST_TMPDIR/groups"
  : >"$GROUPS_FILE"
  STANDIN=""
  export SPOKE_WATCHDOG_INTERVAL=0.2 SPOKE_ORPHAN_GRACE_TENTHS=5
  mock_bin fake-node '
on_term() {
  trap "" TERM
  kill "${child:-}" 2>/dev/null
  sleep "${FAKE_DRAIN:-0}"
  exit "${FAKE_TERM_CODE:-3}"
}
trap on_term TERM
sleep 300 &
child=$!
printf "%s\n" "$child" >"$FAKE_DIR/child.pid"
printf "%s\n" "$$" >"$FAKE_DIR/node.pid"
if [ -n "${FAKE_EXIT_AFTER:-}" ]; then
  sleep "$FAKE_EXIT_AFTER"
  kill "$child" 2>/dev/null
  exit "${FAKE_EXIT_CODE:-5}"
fi
wait'
}

teardown() {
  local pgid
  [ -z "$STANDIN" ] || kill -KILL "$STANDIN" 2>/dev/null || true
  while read -r pgid; do
    case "$pgid" in '' | 0 | 1 | *[!0-9]*) continue ;; esac
    kill -KILL -- "-$pgid" 2>/dev/null || true
  done <"$GROUPS_FILE"
}

start_spoke() {
  python3 -c '
import os, sys
child = os.fork()
if child == 0:
    os.setpgid(0, 0)
    os.execvp("bash", ["bash", "-c", ". devenv/lib/spoke-guard.sh; spoke_supervise fake-node"])
try:
    os.setpgid(child, child)
except OSError:
    pass
with open(sys.argv[1] + "/group", "w") as f:
    f.write("%d\n" % child)
_, st = os.waitpid(child, 0)
with open(sys.argv[1] + "/status", "w") as f:
    f.write("%d\n" % os.waitstatus_to_exitcode(st))
' "$FAKE_DIR" >"$FAKE_DIR/log" 2>&1 3>&- &
  STANDIN=$!
  await 5 test -s "$FAKE_DIR/group"
  read -r GROUP <"$FAKE_DIR/group"
  printf '%s\n' "$GROUP" >>"$GROUPS_FILE"
  await 5 test -s "$FAKE_DIR/node.pid"
  read -r NODE <"$FAKE_DIR/node.pid"
  read -r CHILD <"$FAKE_DIR/child.pid"
}

start_orphan_spoke() {
  python3 -c '
import os, sys, time
parent = os.getpid()
child = os.fork()
if child == 0:
    os.setpgid(0, 0)
    while os.getppid() == parent:
        time.sleep(0.01)
    os.execvp("bash", ["bash", "-c", ". devenv/lib/spoke-guard.sh; spoke_supervise fake-node; echo $? >" + sys.argv[1] + "/status"])
with open(sys.argv[1] + "/group", "w") as f:
    f.write("%d\n" % child)
' "$FAKE_DIR" >"$FAKE_DIR/log" 2>&1 3>&-
  await 5 test -s "$FAKE_DIR/group"
  read -r GROUP <"$FAKE_DIR/group"
  printf '%s\n' "$GROUP" >>"$GROUPS_FILE"
  await 5 test -s "$FAKE_DIR/node.pid"
  read -r NODE <"$FAKE_DIR/node.pid"
  read -r CHILD <"$FAKE_DIR/child.pid"
}

gone() {
  ! kill -0 "$1" 2>/dev/null
}

spoke_status() {
  cat "$FAKE_DIR/status"
}

@test "the watchdog kills node when its parent dies" {
  start_spoke
  kill -KILL "$STANDIN"
  await 5 gone "$NODE"
  await 5 gone "$CHILD"
  await 5 gone "$GROUP"
  grep -q "supervisor PID $STANDIN is gone — ending process group $GROUP" "$FAKE_DIR/log"
}

@test "a TERM to the spoke reaches node and its exit code propagates" {
  export FAKE_TERM_CODE=3
  start_spoke
  kill -TERM "$GROUP"
  await 5 test -s "$FAKE_DIR/status"
  [ "$(spoke_status)" = 3 ]
  gone "$NODE"
  await 5 gone "$CHILD"
}

@test "a group TERM leaves the watchdog waiting for node to drain" {
  export FAKE_DRAIN=1 FAKE_TERM_CODE=4
  start_spoke
  kill -TERM -- "-$GROUP"
  sleep 0.5
  kill -0 "$GROUP"
  kill -0 "$NODE"
  [ ! -e "$FAKE_DIR/status" ]
  await 5 test -s "$FAKE_DIR/status"
  [ "$(spoke_status)" = 4 ]
}

@test "node exiting on its own ends the spoke with its status" {
  export FAKE_EXIT_AFTER=0.3 FAKE_EXIT_CODE=5
  start_spoke
  await 5 test -s "$FAKE_DIR/status"
  [ "$(spoke_status)" = 5 ]
  gone "$GROUP"
  await 5 gone "$CHILD"
}

@test "with no supervisor in the group, node exiting on its own still ends the spoke with its status" {
  export FAKE_EXIT_AFTER=0.3 FAKE_EXIT_CODE=3
  start_orphan_spoke
  await 5 test -s "$FAKE_DIR/status"
  [ "$(spoke_status)" = 3 ]
  await 5 gone "$GROUP"
  await 5 gone "$CHILD"
}
