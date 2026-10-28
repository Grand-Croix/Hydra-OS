setup() {
  cd "$BATS_TEST_DIRNAME/../.."
  . devenv/lib/bats-helpers.bash
  GROUPS_FILE="$BATS_TEST_TMPDIR/groups"
  : >"$GROUPS_FILE"
  mock_bin pgrep 'exit 1'
}

teardown() {
  local pgid
  while read -r pgid; do
    case "$pgid" in '' | 0 | 1 | *[!0-9]*) continue ;; esac
    kill -KILL -- "-$pgid" 2>/dev/null || true
  done <"$GROUPS_FILE"
}

spawn_group() {
  python3 -c '
import os, signal, sys
r, w = os.pipe()
if os.fork() == 0:
    os.close(r)
    os.setpgid(0, 0)
    if sys.argv[2] == "ignore-term":
        signal.signal(signal.SIGTERM, signal.SIG_IGN)
    child = os.fork()
    if child == 0:
        os.execvp("sleep", ["sleep", "300"])
    os.write(w, ("%d %d\n" % (os.getpid(), child)).encode())
    os.close(w)
    os.waitpid(child, 0)
    os._exit(0)
os.close(w)
pids = os.read(r, 64).decode()
with open(sys.argv[1], "w") as f:
    f.write(pids)
' "$BATS_TEST_TMPDIR/pids" "${1:-}" >/dev/null 2>&1 3>&-
  read -r LEADER CHILD <"$BATS_TEST_TMPDIR/pids"
  printf '%s\n' "$LEADER" >>"$GROUPS_FILE"
}

gone() {
  ! kill -0 "$1" 2>/dev/null
}

group_kill() {
  run bash -c '. devenv/lib/reap-stale.sh; kill_group "$@"' _ "$@"
}

@test "a group kill also ends the child the watch parent spawned" {
  spawn_group
  kill -0 "$CHILD"
  group_kill "$LEADER"
  [ "$status" -eq 0 ]
  gone "$LEADER"
  gone "$CHILD"
}

@test "a group kill escalates to SIGKILL when the group ignores SIGTERM" {
  spawn_group ignore-term
  kill -TERM -- "-$LEADER"
  sleep 0.3
  kill -0 "$LEADER"
  kill -0 "$CHILD"
  group_kill "$LEADER" 3
  [ "$status" -eq 0 ]
  gone "$LEADER"
  gone "$CHILD"
}

@test "a group kill refuses the caller's own process group" {
  run python3 -c 'import os, sys; os.setpgid(0, 0); os.execvp("bash", ["bash", "-c"] + sys.argv[1:])' '
    printf "%s\n" "$$" >>"$1"
    . devenv/lib/reap-stale.sh
    sleep 300 >/dev/null 2>&1 3>&- &
    kill_group "$!" 3
    printf "%s " "$?"
    kill -0 "$!" && printf alive
  ' _ "$GROUPS_FILE"
  [ "$status" -eq 0 ]
  [ "$output" = "1 alive" ]
}

@test "a group kill refuses a process group a live process-compose shares" {
  spawn_group
  mock_bin pgrep "printf '%s\\n' $LEADER"
  group_kill "$LEADER" 3
  [ "$status" -eq 1 ]
  kill -0 "$LEADER"
  kill -0 "$CHILD"
}
