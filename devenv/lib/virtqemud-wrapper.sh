#!/usr/bin/env bash
# adopt-or-spawn: one user-session virtqemud serves every stack's domains on this host.
# Never pkill here — a sibling stack's VMs are served by the same daemon.
set -euo pipefail

# the [v] bracket keeps a sibling wrapper's concurrent `pgrep -f` (whose argv
# contains the literal pattern) from matching itself — otherwise two wrappers
# starting together both false-adopt and no daemon ever spawns.
# a transient --timeout=120 daemon never expires while a domain runs or a client is
# connected, so it is adopted like the permanent one; the holder spawns when it exits
adopted=0
while pgrep -f '[v]irtqemud --timeout[= ]' >/dev/null 2>&1; do
  if [ "$adopted" = 0 ]; then
    echo "virtqemud already running; adopting (this process holds until that daemon exits)"
    adopted=1
  fi
  sleep "${VIRTQEMUD_ADOPT_POLL:-1}"
done
[ "$adopted" = 0 ] || echo "adopted virtqemud exited; spawning virtqemud --timeout 0"

rm -f "$HOME/.cache/libvirt/virtqemud.pid" \
  "$HOME/.cache/libvirt/virtqemud-sock" \
  "$HOME/.cache/libvirt/virtqemud-admin-sock"
exec virtqemud --timeout 0
