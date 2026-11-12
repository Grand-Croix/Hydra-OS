#!/usr/bin/env bash
# task libvirt:up — ensure libvirt is running.
# macOS: no-op — virtqemud is now the supervised `virtqemud` process-compose process.
# Linux: system libvirtd (the only platform this task does work on).
if [ "$(uname)" = "Darwin" ]; then
  echo "  ✓ macOS virtqemud is supervised by the 'virtqemud' process (skip)"
else
  # only virsh can answer whether qemu:///system is usable — an active unit says nothing about
  # socket permissions, so systemctl only classifies a failure virsh has already found.
  if out=$(virsh --connect qemu:///system list 2>&1); then
    echo "  ✓ system libvirtd active"
  else
    if [ -n "$out" ]; then
      printf '%s\n' "$out" | head -3 | sed 's/^/    /' >&2
    fi
    case "$out" in
    *"ermission denied"*)
      echo "❌ the libvirt socket refused this user — a permissions problem, not a start problem" >&2
      # the same socket-group split as host-access-check.sh check_libvirt and fleet._libvirt_issue
      group=libvirt
      for sock in ${BROKK_LIBVIRT_SOCKETS:-/var/run/libvirt/libvirt-sock /run/libvirt/virtqemud-sock}; do
        if [ -e "$sock" ] && g=$(stat -c %G "$sock" 2>/dev/null); then
          group=$g
          break
        fi
      done
      # `id -nG <user>` reads the group database, bare `id -nG` this process: usermod ran after this login
      if id -nG | tr ' ' '\n' | grep -qx "$group"; then
        echo "   this login already holds the '$group' group — check the socket's owner and mode" >&2
      elif id -nG "$(id -un)" | tr ' ' '\n' | grep -qx "$group"; then
        echo "   the '$group' group is in the database but not in this login — start a new login, then restart" >&2
        echo "   the stack from it (task down && task up); a control-center recreate keeps the old groups" >&2
      else
        echo "   join the '$group' group, then log out and back in (a new shell does not pick it up):" >&2
        echo "     sudo usermod -aG $group \"\$(id -un)\"" >&2
      fi
      exit 1
      ;;
    esac
    if systemctl is-active --quiet libvirtd 2>/dev/null ||
      systemctl is-active --quiet virtqemud.socket 2>/dev/null; then
      echo "❌ libvirtd is active but qemu:///system is unreachable (see the error above)" >&2
      exit 1
    fi
    # via the privileged helper (svc-start enforces a fixed {libvirtd, virtqemud.socket} allowlist).
    sudo "$LOCAL_SIM_PRIV_BIN" svc-start libvirtd 2>/dev/null || sudo "$LOCAL_SIM_PRIV_BIN" svc-start virtqemud.socket 2>/dev/null || true
    if virsh --connect qemu:///system list >/dev/null 2>&1; then
      echo "  ✓ libvirtd started"
    else
      echo "❌ system libvirtd is not reachable (try: sudo systemctl start libvirtd)" >&2
      exit 1
    fi
  fi
fi
