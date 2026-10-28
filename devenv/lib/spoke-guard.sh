#!/usr/bin/env bash
# sourced by the spoke exec (modules/spoke.nix): process-compose tracks devenv-tasks, not node, so
# an orphaned bridge keeps the spoke ports and answers the health probe for the start that follows.

. "$(dirname "${BASH_SOURCE[0]}")/reap-stale.sh"

# not port-guard.sh: that is the preflight's datastore gate, a script that exits instead of returning
spoke_port_guard() { # <root> <port>... → 0 once every port is free; 1 names the holder it refused
  local root="$1" port pid cmd started pgid
  shift
  for port in "$@"; do
    for pid in $("${REAP_LSOF:-lsof}" -nP -iTCP:"$port" -sTCP:LISTEN -t 2>/dev/null); do
      bridge_orphan "$pid" "$root" || continue
      if [ "${BROKK_NO_REAP:-}" = "1" ]; then
        cmd="$(ps -o command= -p "$pid" 2>/dev/null)"
        started="$(ps -o lstart= -p "$pid" 2>/dev/null)"
        pgid="$(proc_pgid "$pid")"
        printf '✗ spoke: port %s held by an orphaned bridge (PID %s, group %s) — BROKK_NO_REAP=1, not reaping\n    %s (running since %s)\n    reap it:  kill -TERM -- -%s   (or unset BROKK_NO_REAP to auto-reap)\n' \
          "$port" "$pid" "$pgid" "$cmd" "$started" "$pgid" >&2
        return 1
      fi
      printf 'spoke: port %s held by an orphaned bridge of this checkout (PID %s, group %s) — ending it\n' \
        "$port" "$pid" "$(proc_pgid "$pid")"
      kill_group "$pid"
    done
    pid="$("${REAP_LSOF:-lsof}" -nP -iTCP:"$port" -sTCP:LISTEN -t 2>/dev/null | head -n 1)"
    [ -n "$pid" ] || continue
    cmd="$(ps -o command= -p "$pid" 2>/dev/null)"
    printf '✗ spoke: port %s is held by PID %s — %s\n' "$port" "$pid" "$cmd" >&2
    return 1
  done
  return 0
}

# node stays in this shell's group, which devenv-tasks kills on a normal exit; this covers a lost one
spoke_supervise() { # <cmd> [args...] → the command's exit status
  set +e
  local group sup node i
  group="$(proc_pgid $$)"
  sup="$(ps -o ppid= -p $$ 2>/dev/null | tr -d ' ')"
  while [ -n "$sup" ] && [ "$sup" != 0 ] && [ "$sup" != 1 ] && [ "$(proc_pgid "$sup")" = "$group" ]; do
    sup="$(ps -o ppid= -p "$sup" 2>/dev/null | tr -d ' ')"
  done
  # kill -0 1 fails with EPERM, which the poll would read as a lost supervisor
  case "$sup" in 0 | 1) sup="" ;; esac
  "$@" &
  node=$!
  # node --watch dies of HUP without ending its bridge child, so every stop reaches it as TERM
  trap 'kill -TERM "$node" 2>/dev/null' TERM INT HUP
  while [ -n "$sup" ] && kill -0 "$node" 2>/dev/null; do
    sleep "${SPOKE_WATCHDOG_INTERVAL:-1}"
    kill -0 "$sup" 2>/dev/null && continue
    printf 'spoke: supervisor PID %s is gone — ending process group %s\n' "$sup" "$group" >&2
    trap '' TERM INT HUP
    kill -TERM -- "-$group" 2>/dev/null
    for ((i = 0; i < ${SPOKE_ORPHAN_GRACE_TENTHS:-50}; i++)); do
      kill -0 "$node" 2>/dev/null || break
      sleep 0.1
    done
    # this ends the shell too: with the supervisor gone, nothing reads its exit status
    kill -KILL -- "-$group" 2>/dev/null
  done
  while kill -0 "$node" 2>/dev/null; do
    wait "$node"
  done
  wait "$node"
}
