from __future__ import annotations

import json
import uuid
from pathlib import Path

import local.config as cfg
import pytest
from local.derived import LOCAL_NS
from local.seed.overlay import (
    ACTIVE_OVERLAY,
    on_conflict,
    prefix_uuid,
    range_uuid,
    removed_seed_keys,
    seed_key,
    vlan_group_uuid,
    vlan_uuid,
    vrf_uuid,
)
from local.zones import zone_uuid

_ORG = "00000000-0000-0000-0000-000000000000"
_FIXTURE = Path(__file__).resolve().parent / "fixtures/active-overlay.json"


@pytest.fixture
def state_root(tmp_path, monkeypatch):
    monkeypatch.setenv("LOCAL_STATE", str(tmp_path))
    cfg.get_settings.cache_clear()
    return tmp_path


def _fixture() -> dict:
    return json.loads(_FIXTURE.read_text())


def _write_overlay(root, doc) -> None:
    path = root / ACTIVE_OVERLAY
    path.parent.mkdir(parents=True)
    path.write_text(json.dumps(doc))


def test_seed_key_names_a_zone_row_by_kind_slug_and_zone_index():
    assert seed_key("vlan", 0, "data") == "vlan/data@zone-0"


def test_seed_key_names_an_org_row_without_a_zone():
    assert seed_key("vrf", None, "default") == "vrf/default"


def test_prefix_uuid_derives_from_the_zone_and_slug():
    zone = zone_uuid(0)
    assert prefix_uuid(zone, "primary") == str(uuid.uuid5(LOCAL_NS, f"prefix:{zone}:primary"))


def test_vrf_uuid_derives_from_the_org():
    assert vrf_uuid(_ORG) == str(uuid.uuid5(LOCAL_NS, f"vrf:{_ORG}:default"))


def test_vlan_group_uuid_derives_from_the_zone():
    zone = zone_uuid(0)
    assert vlan_group_uuid(zone) == str(uuid.uuid5(LOCAL_NS, f"vlan-group:{zone}"))


def test_vlan_uuid_derives_from_the_zone_and_slug():
    zone = zone_uuid(0)
    assert vlan_uuid(zone, "data") == str(uuid.uuid5(LOCAL_NS, f"vlan:{zone}:data"))


def test_range_uuid_derives_from_the_zone_and_slug():
    zone = zone_uuid(0)
    assert range_uuid(zone, "primary-admin") == str(uuid.uuid5(LOCAL_NS, f"ip-range:{zone}:primary-admin"))


def test_no_active_overlay_removes_nothing(state_root):
    assert removed_seed_keys() == frozenset()


def test_the_removed_keys_are_the_union_of_both_layers(state_root):
    _write_overlay(state_root, _fixture())
    assert removed_seed_keys() == frozenset({"prefix/management@zone-0", "vlan/data@zone-0", "vrf/default"})


def test_a_null_preset_layer_leaves_the_bundle_removes(state_root):
    doc = _fixture()
    doc["layers"][0]["overlay"] = None
    _write_overlay(state_root, doc)
    assert removed_seed_keys() == frozenset({"vlan/data@zone-0", "vrf/default"})


def test_two_null_layers_remove_nothing(state_root):
    doc = _fixture()
    for layer in doc["layers"]:
        layer["overlay"] = None
    _write_overlay(state_root, doc)
    assert removed_seed_keys() == frozenset()


def test_a_file_that_is_not_an_active_overlay_fails_the_seed(state_root):
    _write_overlay(state_root, {"remove": ["vlan/data@zone-0"]})
    with pytest.raises(ValueError, match="ActiveOverlay"):
        removed_seed_keys()


def test_layers_out_of_order_fail_the_seed(state_root):
    doc = _fixture()
    doc["layers"].reverse()
    _write_overlay(state_root, doc)
    with pytest.raises(ValueError, match="layers"):
        removed_seed_keys()


def test_a_malformed_remove_list_fails_the_seed(state_root):
    doc = _fixture()
    doc["layers"][1]["overlay"]["remove"] = "vlan/data@zone-0"
    _write_overlay(state_root, doc)
    with pytest.raises(ValueError, match="remove"):
        removed_seed_keys()


def test_a_kept_key_updates_on_conflict():
    assert on_conflict("    name = EXCLUDED.name", removed=False) == (
        "ON CONFLICT (id) DO UPDATE SET\n    name = EXCLUDED.name;"
    )


def test_a_removed_key_is_inserted_once_and_never_updated():
    assert on_conflict("    name = EXCLUDED.name", removed=True) == "ON CONFLICT DO NOTHING;"
