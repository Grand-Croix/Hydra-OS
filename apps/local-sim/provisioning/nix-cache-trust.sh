#!/usr/bin/env bash
set -euo pipefail

NIX_CACHE_URL=https://nix.cache.hydrahost.com
NIX_CACHE_PUBLIC_KEY=nix.cache.hydra.host-1:UvxojH6MMQVKvV/NujibzYvXB4t/8hR6na+qnqIoc30=

nix_cmd() { nix --extra-experimental-features nix-command "$@"; }

configured() {
  local substituters
  substituters=" $(nix_cmd config show substituters 2>/dev/null || true) "
  [[ $substituters == *" $NIX_CACHE_URL "* ]]
}

daemon_trusts_user() {
  local info
  info=$(nix_cmd store info --json 2>/dev/null || true)
  [[ $info =~ \"trusted\":[[:space:]]*(true|1) ]]
}

restart_daemon() {
  case "$(uname -s)" in
  Darwin)
    local label
    for label in systems.determinate.nix-daemon org.nixos.nix-daemon; do
      if sudo launchctl print "system/$label" >/dev/null 2>&1; then
        sudo launchctl kickstart -k "system/$label"
        return 0
      fi
    done
    ;;
  Linux)
    sudo systemctl restart nix-daemon 2>/dev/null || true
    ;;
  esac
}

if ! command -v nix >/dev/null 2>&1; then
  echo "· team nix cache skipped (nix is not installed yet)"
  exit 0
fi

if configured; then
  echo "✓ team nix cache already configured ($NIX_CACHE_URL)"
  exit 0
fi

if ! curl -fs -m 10 -o /dev/null "$NIX_CACHE_URL/nix-cache-info"; then
  echo "· team nix cache skipped ($NIX_CACHE_URL is not serving a cache yet)"
  exit 0
fi

entries="extra-substituters = $NIX_CACHE_URL
extra-trusted-public-keys = $NIX_CACHE_PUBLIC_KEY"

if daemon_trusts_user; then
  conf="${XDG_CONFIG_HOME:-$HOME/.config}/nix/nix.conf"
  mkdir -p "$(dirname "$conf")"
  if ! grep -qF "$NIX_CACHE_URL" "$conf" 2>/dev/null; then
    printf '%s\n' "$entries" >>"$conf"
  fi
else
  conf=/etc/nix/nix.custom.conf
  [ -f "$conf" ] || conf=/etc/nix/nix.conf
  if ! grep -qF "$NIX_CACHE_URL" "$conf" 2>/dev/null; then
    printf '%s\n' "$entries" | sudo tee -a "$conf" >/dev/null
  fi
  restart_daemon
fi

if configured; then
  echo "✓ team nix cache added to $conf ($NIX_CACHE_URL)"
else
  echo "⚠ added the team nix cache to $conf, but nix does not list it as a substituter" >&2
  exit 1
fi
