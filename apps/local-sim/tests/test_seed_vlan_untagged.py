# proves every sim VLAN seeds and re-seeds with tagServers off: the sim network is untagged, so a
# server-tagged VLAN boots a commissioned VM on an eth0.<vid> that cannot reach the bridge.
from __future__ import annotations

import importlib.util
import re
from pathlib import Path

import local.config as cfg

_SQL_SEED = Path(__file__).resolve().parents[1] / "sql-seed"
_FIXTURE_FLEET = Path(__file__).resolve().parent / "fixtures" / "fleet.yml"


def _generate(tmp_path, monkeypatch) -> str:
    monkeypatch.setenv("LOCAL_FLEET_PATH", str(_FIXTURE_FLEET))
    monkeypatch.setenv("LOCAL_STATE", str(tmp_path))
    cfg.get_settings.cache_clear()
    spec = importlib.util.spec_from_file_location("vlans_ip_ranges", _SQL_SEED / "48-vlans-ip-ranges.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.generate()


def test_every_vlan_insert_turns_server_tagging_off(tmp_path, monkeypatch):
    statements = re.findall(r'INSERT INTO "Vlan".*?;\n', _generate(tmp_path, monkeypatch), re.S)
    assert statements
    for statement in statements:
        assert '"vlanGroupId", "tagServers",' in statement
        assert re.search(r"'[^']*', false,\n\s+NOW\(\), NOW\(\)", statement)
        assert '"tagServers" = EXCLUDED."tagServers"' in statement
