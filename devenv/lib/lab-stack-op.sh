#!/usr/bin/env bash
# Start one control-center stack op by id and print how to follow the run. Reads LAB_PORT.
set -uo pipefail

op=${1:?usage: lab-stack-op.sh <op-id>}
: "${LAB_PORT:?LAB_PORT unset — eval \"\$(stack-env)\" first}"

# no -f: a 4xx/5xx body carries the control center's own reason, and the status rides the last line.
out=$(curl -sS --max-time 30 -w '\n%{http_code}' -X POST "http://localhost:${LAB_PORT}/api/stack/runs" \
  -H 'content-type: application/json' -d "{\"opId\":\"$op\"}")
rc=$?
case $rc in
0) ;;
7 | 28)
  echo "failed to start $op: the control center did not answer on :$LAB_PORT"
  exit 1
  ;;
*)
  echo "failed to start $op: curl exit $rc"
  exit 1
  ;;
esac

status=${out##*$'\n'}
body=${out%$'\n'*}

case $status in
2[0-9][0-9]) ;;
*)
  reason=$(printf '%s' "$body" | python3 -c '
import json, sys
raw = sys.stdin.read()
try:
    doc = json.loads(raw)
except ValueError:
    doc = None
if isinstance(doc, dict):
    for key in ("error", "message"):
        if isinstance(doc.get(key), str) and doc[key]:
            print(doc[key])
            sys.exit(0)
print(raw)
')
  echo "failed to start $op (HTTP $status): $reason"
  exit 1
  ;;
esac

rid=$(printf '%s' "$body" | python3 -c '
import json, sys
try:
    doc = json.load(sys.stdin)
except ValueError:
    doc = None
rid = doc.get("runId") if isinstance(doc, dict) else None
print(rid if isinstance(rid, str) else "")
')
if [ -z "$rid" ]; then
  echo "failed to start $op (HTTP $status): no runId in the answer"
  exit 1
fi
echo "started $op run=$rid"
echo "watch on the control center /fleet page, or stream:"
echo "  curl -N http://localhost:${LAB_PORT}/api/runs/$rid/stream"
