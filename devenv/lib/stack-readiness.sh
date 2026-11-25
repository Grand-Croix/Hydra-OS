#!/usr/bin/env bash
# The readiness verdict a bring-up prints after its reconcile: the processes that are not up and the
# init tasks that failed this bring-up. It reads the artifacts devenv/lib/with-task-log.sh writes
# (line 1 of <task>.status is the exit code; a sidecar older than the pc socket is a previous
# bring-up's) and resolves the log dir and socket exactly as begin_task_log does.
#
# usage: . stack-readiness.sh; stack_readiness_report <stack-reconcile rc>
# STACK_NOT_READY_RC is distinct from every code a bring-up already uses (3 bm drift, 78 re-login).
STACK_NOT_READY_RC=75

_stack_readiness_log_dir() {
  printf '%s\n' "${DEVENV_RUNTIME:-${TMPDIR:-/tmp}}/processes/logs"
}

_stack_readiness_socket() {
  printf '%s\n' "${PC_SOCKET_PATH:-${DEVENV_RUNTIME:-}/pc.sock}"
}

stack_readiness_failed_tasks() {
  local dir sock f code name
  dir=$(_stack_readiness_log_dir)
  sock=$(_stack_readiness_socket)
  [ -e "$sock" ] || return 0
  for f in "$dir"/*.status; do
    [ -f "$f" ] || continue
    # same epoch test as the writer: a sidecar not older than the socket is this bring-up's
    [ "$f" -ot "$sock" ] && continue
    code=$(head -n 1 "$f" 2>/dev/null | tr -d '[:space:]')
    [ "$code" = 0 ] && continue
    name=${f##*/}
    printf '%s (exit %s)\n' "${name%.status}" "${code:-?}"
  done
}

stack_readiness_not_ready_procs() {
  local sock
  sock=$(_stack_readiness_socket)
  process-compose -U -u "$sock" process list -o json 2>/dev/null | python3 -c '
import json, sys
try:
    procs = json.load(sys.stdin)
except ValueError:
    sys.exit(0)
if not isinstance(procs, list):
    sys.exit(0)
for p in procs:
    if not isinstance(p, dict):
        continue
    status = str(p.get("status") or "")
    if status == "Disabled" or (status == "Completed" and p.get("exit_code") == 0):
        continue
    # the lenient is_up rule: Running and not reporting Not Ready
    if status == "Running" and str(p.get("is_ready") or "") != "Not Ready":
        continue
    print(p.get("name", "?"))
' 2>/dev/null || true
}

# a process the reconcile never touches (the fleet) can end with an error while every reconciled
# tier is ready. 130/137/143 are stops, the same three the installer's own check allows.
stack_readiness_dead_procs() {
  local sock
  sock=$(_stack_readiness_socket)
  process-compose -U -u "$sock" process list -o json 2>/dev/null | python3 -c '
import json, sys
try:
    procs = json.load(sys.stdin)
except ValueError:
    sys.exit(0)
if not isinstance(procs, list):
    sys.exit(0)
for p in procs:
    if not isinstance(p, dict):
        continue
    if str(p.get("status") or "") not in ("Completed", "Error"):
        continue
    code = p.get("exit_code")
    if not isinstance(code, int) or code in (0, 130, 137, 143):
        continue
    print(p.get("name", "?"))
' 2>/dev/null || true
}

_stack_readiness_join() {
  local out='' line
  while IFS= read -r line; do
    [ -n "$line" ] || continue
    out="${out:+$out, }$line"
  done
  printf '%s' "$out"
}

stack_readiness_report() { # <stack-reconcile rc>
  local rc=${1:-0} tasks procs dead
  tasks=$(stack_readiness_failed_tasks | _stack_readiness_join)
  dead=$(stack_readiness_dead_procs | _stack_readiness_join)
  if [ "$rc" = 0 ] && [ -z "$tasks" ] && [ -z "$dead" ]; then return 0; fi
  procs=$(stack_readiness_not_ready_procs | _stack_readiness_join)
  if [ -z "$procs" ]; then
    if [ "$rc" != 0 ]; then procs="reconcile exit $rc"; else procs="every process up"; fi
  fi
  echo "⚠ not ready: $procs; failed init tasks: ${tasks:-none}"
  return "$STACK_NOT_READY_RC"
}
