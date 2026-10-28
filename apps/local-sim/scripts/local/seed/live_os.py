from __future__ import annotations

# mirror of packages/utils/src/live-os.ts, pinned by tests/test_live_os_mirror.py
LIVE_OS_FLAVORS: dict[str, str] = {"brokkr-live": "full", "brokkr-live-light": "light"}

LIVE_OS_GROUP_SLUG = "liveOS"

# layer-forge's names for them; seeded only when the manifest is unreachable or omits one
OFFLINE_LIVE_OS_NAMES: dict[str, str] = {
    "brokkr-live": "Brokkr Live OS Bundle",
    "brokkr-live-light": "Brokkr Live OS Bundle (Light)",
}

# a simulated VM cannot boot the full image
SIM_VM_LIVE_OS = "brokkr-live-light"

# a real machine boots the full image whatever its zone defaults to
BAREMETAL_LIVE_OS = "brokkr-live"
