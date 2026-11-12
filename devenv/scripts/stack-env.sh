#!/usr/bin/env bash
# this checkout's stack env as KEY=value lines, for `eval "$(stack-env)"` in the Taskfile verbs.
# The slot comes from the host registry and the ports + state root from `devenv eval`, which
# renders modules/ports.nix forSlot for the claimed slot. A shell's own env can predate the claim:
# the first `task up` in a checkout claims mid-run, after direnv already evaluated slot 0.
set -euo pipefail
cd "$(dirname "$0")/../.."
. devenv/lib/stack-registry.sh

: "${DEVENV_ROOT:?DEVENV_ROOT unset — run inside the devenv shell}"

slot=""
while IFS= read -r entry; do
  [ -n "$entry" ] || continue
  if [ "$(printf '%s' "$entry" | json_get checkout)" = "$DEVENV_ROOT" ]; then
    slot=$(printf '%s' "$entry" | json_get slot)
    break
  fi
done < <(stack_registry_list)

if [ -z "$slot" ]; then
  echo "stack-env: $DEVENV_ROOT holds no stack slot — run 'task up' from it first" >&2
  exit 1
fi
assert_slot "$slot"

# secretspec's require_reason refuses an agent's eval without a reason; this one reads only config
if ! evaluated=$(cd "$DEVENV_ROOT" &&
  SECRETSPEC_REASON="${SECRETSPEC_REASON:-stack-env: read the stack slot and ports of this checkout}" \
    devenv --quiet eval stack.slot ports env.LOCAL_STATE); then
  echo "stack-env: devenv eval of stack.slot/ports failed in $DEVENV_ROOT — fix the error above (set SECRETSPEC_REASON if secretspec refused), then re-run" >&2
  exit 1
fi

printf '%s' "$evaluated" | python3 -c '
import json, shlex, sys

claimed = int(sys.argv[1])
doc = json.load(sys.stdin)
evaluated = doc["stack.slot"]
if evaluated != claimed:
    sys.exit(f"stack-env: the registry gives this checkout slot {claimed} but devenv evaluates "
             f"slot {evaluated} — migrate with task stack:reslot")
ports = doc["ports"]
env = {
    "STACK_SLOT": claimed,
    "LAB_PORT": ports["lab"],
    "LAB_WEB_PORT": ports["labWeb"],
    "HUB_API_PORT_BASE": ports["hubApi"]["base"],
    "SPOKE_PORT_BASE": ports["spoke"]["base"],
    "LOCAL_STATE": doc["env.LOCAL_STATE"],
}
for key, value in env.items():
    print(f"{key}={shlex.quote(str(value))}")
' "$slot"
