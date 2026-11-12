from __future__ import annotations

# mirror of packages/utils/src/live-os.ts, pinned by tests/test_live_os_mirror.py
LIVE_OS_FLAVORS: dict[str, str] = {"brokkr-live": "full", "brokkr-live-light": "light"}

# a simulated VM cannot boot the full image
SIM_VM_LIVE_OS = "brokkr-live-light"

# a real machine boots the full image whatever its zone defaults to
BAREMETAL_LIVE_OS = "brokkr-live"
