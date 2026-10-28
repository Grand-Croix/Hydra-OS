import re
from pathlib import Path

from local.seed.live_os import BAREMETAL_LIVE_OS, LIVE_OS_FLAVORS, OFFLINE_LIVE_OS_NAMES, SIM_VM_LIVE_OS

_TS = Path(__file__).resolve().parents[3] / "packages" / "utils" / "src" / "live-os.ts"


def test_live_os_flavors_match_the_typescript_declaration():
    declared = dict(re.findall(r"'(brokkr-live[\w-]*)': \{ flavor: '(\w+)' \}", _TS.read_text()))
    assert declared == LIVE_OS_FLAVORS


def test_offline_names_and_the_vm_choice_use_declared_slugs():
    assert set(OFFLINE_LIVE_OS_NAMES) == set(LIVE_OS_FLAVORS)
    assert LIVE_OS_FLAVORS[SIM_VM_LIVE_OS] == "light"
    assert LIVE_OS_FLAVORS[BAREMETAL_LIVE_OS] == "full"
