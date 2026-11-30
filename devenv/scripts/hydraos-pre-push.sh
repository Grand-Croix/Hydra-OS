#!/usr/bin/env bash
# body of the pre-push hook (devenv/modules/dx.nix runs the store copy of this file).
set -euo pipefail

# Render output live on the terminal instead of letting prek buffer it (prek surfaces a
# hook's captured output only on failure). Pairs with turbo's stream renderer below. No
# /dev/tty (CI / non-interactive push) → leave stdio as-is.
if [ -z "${BROKKR_PRE_PUSH_NO_TTY:-}" ] && { : >/dev/tty; } 2>/dev/null; then
  exec >/dev/tty 2>&1 </dev/tty
fi

echo "Ensuring workspace dependencies are installed..."
if command -v hydraos-pnpm-install >/dev/null 2>&1; then
  hydraos-pnpm-install --frozen-lockfile
else
  pnpm install --frozen-lockfile
fi

# turbo's interactive TUI (turbo.json `ui: "tui"`) panics under prek — its crossterm input
# reader has no controlling terminal as a wrapped git hook ("reader source not set"). Force
# the stream renderer for the pre-push run.
if base=$(git merge-base origin/master HEAD 2>/dev/null); then
  echo "pre-push: checking packages changed since $base"
  pnpm turbo run typecheck test "--filter=...[$base...HEAD]" --ui stream
else
  echo "pre-push: no merge-base with origin/master; checking the full graph"
  pnpm turbo run typecheck test --ui stream
fi
