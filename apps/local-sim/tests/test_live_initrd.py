from __future__ import annotations

import os
import subprocess
import time
from pathlib import Path
from unittest.mock import patch

import pytest
from local import live_initrd
from local.config import get_settings
from local.live_initrd import (
    _AGENT_BUNDLE_REL,
    _AGENT_SERVICE_REL,
    _LIVE_SRC,
    MERGED_USR_TOP_LEVEL,
    LiveInitrdBuildError,
    _agent_inputs,
    _cpio_entries,
    _cpio_pack,
    _live_img_is_stale,
    _live_inputs,
    _needs_rebuild,
    _stage_agent_unit,
    build_bridge_agent_initrd,
    build_live_initrd,
    merged_usr_top_level,
)

_REPO_ROOT = Path(__file__).resolve().parents[3]


def _redirect_paths(monkeypatch, hub_repo, builds_dir):
    output = builds_dir / "brokkr-live.img"
    monkeypatch.setenv("HUB_REPO_PATH", str(hub_repo))
    monkeypatch.setenv("BRIDGE_PERSISTENT_STORAGE", str(builds_dir.parent))
    get_settings.cache_clear()
    return output


@pytest.fixture
def live_layout(tmp_path, monkeypatch):
    hub_repo = tmp_path / "hub-repo"
    (hub_repo / "apps" / "bridge" / "boot" / "initrd-live").mkdir(parents=True)
    (hub_repo / "apps" / "bridge" / "boot" / "initrd-live" / "hello.sh").write_text("#!/bin/sh\necho hi\n")

    builds_dir = tmp_path / "initrd-builds"
    builds_dir.mkdir()
    output = _redirect_paths(monkeypatch, hub_repo, builds_dir)
    return hub_repo, builds_dir, output


def test_missing_repo_raises_clear_error(tmp_path, monkeypatch):
    monkeypatch.setenv("HUB_REPO_PATH", str(tmp_path / "does-not-exist"))
    get_settings.cache_clear()
    with pytest.raises(LiveInitrdBuildError, match="repo not found"):
        build_live_initrd()


def test_missing_source_tree_raises(tmp_path, monkeypatch):
    fake = tmp_path / "hub-repo"
    fake.mkdir()
    monkeypatch.setenv("HUB_REPO_PATH", str(fake))
    get_settings.cache_clear()
    with pytest.raises(LiveInitrdBuildError, match="no input files found"):
        build_live_initrd()


def test_packs_with_cpio(live_layout):
    _, _, output = live_layout

    result, rebuilt = build_live_initrd()

    assert result == output
    assert rebuilt is True
    assert output.is_file()
    assert output.stat().st_size > 0
    assert output.read_bytes()[:6] == b"070701"


def test_cpio_failure_surfaces_clear_message(live_layout):
    def fake_run(cmd, **kwargs):
        if "-o" in cmd:
            return subprocess.CompletedProcess(cmd, 1, stderr=b"cpio: pack went wrong")
        return subprocess.CompletedProcess(cmd, 0, stdout="")

    with patch.object(live_initrd.subprocess, "run", side_effect=fake_run):
        with pytest.raises(LiveInitrdBuildError, match="cpio failed"):
            build_live_initrd()


def test_cpio_silent_failure_also_caught(live_layout):
    def fake_run(cmd, **kwargs):
        if "-o" in cmd:
            return subprocess.CompletedProcess(cmd, 0, stderr=b"")
        return subprocess.CompletedProcess(cmd, 0, stdout="")

    with patch.object(live_initrd.subprocess, "run", side_effect=fake_run):
        with pytest.raises(LiveInitrdBuildError, match="cpio failed"):
            build_live_initrd()


def test_skip_when_output_is_newer_than_sources(live_layout):
    _, _, output = live_layout
    output.write_bytes(b"070701existing-cpio-bytes\n")
    later = time.time() + 100
    os.utime(output, (later, later))

    assert _needs_rebuild(output, _live_inputs()) is False

    with patch.object(live_initrd.subprocess, "run") as run_spy:
        build_live_initrd()

    for call in run_spy.call_args_list:
        cmd = call.args[0]
        assert "-o" not in cmd, f"unexpected cpio pack call: {cmd}"


def test_force_rebuilds_even_when_fresh(live_layout):
    _, _, output = live_layout
    output.write_bytes(b"070701existing\n")
    later = time.time() + 100
    os.utime(output, (later, later))

    _, rebuilt = build_live_initrd(force=True)

    assert rebuilt is True
    assert output.is_file()
    assert output.read_bytes()[:6] == b"070701"


def test_stage_agent_unit_injects_sim_flag(tmp_path):
    src = tmp_path / "unit.service"
    src.write_text(
        "[Unit]\nDescription=x\n\n[Service]\nEnvironment=NODE_ENV=production\n\n[Install]\nWantedBy=multi-user.target\n"
    )
    dest = tmp_path / "out.service"

    _stage_agent_unit(src, dest)

    text = dest.read_text()
    assert "Environment=LOCAL_SIMULATION_ENABLED=true" in text
    assert text.index("LOCAL_SIMULATION_ENABLED") > text.index("[Service]")
    assert text.index("LOCAL_SIMULATION_ENABLED") < text.index("[Install]")


def test_stage_agent_unit_idempotent(tmp_path):
    src = tmp_path / "unit.service"
    src.write_text("[Service]\nEnvironment=LOCAL_SIMULATION_ENABLED=true\nEnvironment=NODE_ENV=production\n")
    dest = tmp_path / "out.service"

    _stage_agent_unit(src, dest)

    assert dest.read_text().count("LOCAL_SIMULATION_ENABLED") == 1


def test_agent_inputs_include_build_script(monkeypatch, tmp_path):
    monkeypatch.setenv("HUB_REPO_PATH", str(tmp_path))
    get_settings.cache_clear()
    assert live_initrd.__file__ in {str(p) for p in _agent_inputs()}


def test_committed_agent_unit_still_has_service_anchor(tmp_path):
    src = _REPO_ROOT / _AGENT_SERVICE_REL
    assert src.is_file(), f"agent unit missing at {src}"
    dest = tmp_path / "out.service"

    _stage_agent_unit(src, dest)

    assert "Environment=LOCAL_SIMULATION_ENABLED=true" in dest.read_text()


def test_merged_usr_top_level_check_flags_a_directory_entry():
    entries = [".", "./sbin", "sbin/dhclient", "usr/sbin/dhclient", "scripts/init-top/brokkr", "lib64"]

    assert merged_usr_top_level(entries) == {"sbin", "lib64"}
    assert merged_usr_top_level(["usr/bin/x", "brokkr/etc/y"]) == set()


def test_source_tree_has_no_merged_usr_top_level_dirs():
    src = _REPO_ROOT / _LIVE_SRC
    tops = sorted(p.name for p in src.iterdir())

    assert tops, f"empty overlay source tree at {src}"
    assert not set(tops) & MERGED_USR_TOP_LEVEL, tops


def test_overlay_has_no_merged_usr_top_level_dirs(tmp_path, monkeypatch):
    builds_dir = tmp_path / "initrd-builds"
    builds_dir.mkdir()
    output = _redirect_paths(monkeypatch, _REPO_ROOT, builds_dir)

    result, rebuilt = build_live_initrd(force=True)
    entries = _cpio_entries(result)

    assert result == output and rebuilt is True
    assert "scripts" in {e.removeprefix("./").split("/", 1)[0] for e in entries}
    assert merged_usr_top_level(entries) == set(), sorted(entries)


def test_agent_overlay_has_no_merged_usr_top_level_dirs(tmp_path, monkeypatch):
    hub_repo = tmp_path / "hub-repo"
    bundle = hub_repo / _AGENT_BUNDLE_REL
    bundle.parent.mkdir(parents=True)
    bundle.write_text("bundle\n")
    service = hub_repo / _AGENT_SERVICE_REL
    service.parent.mkdir(parents=True)
    service.write_text((_REPO_ROOT / _AGENT_SERVICE_REL).read_text())
    (hub_repo / _LIVE_SRC).mkdir(parents=True)
    builds_dir = tmp_path / "initrd-builds"
    builds_dir.mkdir()
    _redirect_paths(monkeypatch, hub_repo, builds_dir)

    result, rebuilt = build_bridge_agent_initrd(force=True)
    entries = _cpio_entries(result)

    assert rebuilt is True
    assert "brokkr/opt/brokkr/agent/main.js" in entries
    assert merged_usr_top_level(entries) == set(), sorted(entries)


def test_stale_merged_usr_entry_forces_rebuild_while_a_clean_image_does_not(live_layout, tmp_path):
    _, _, output = live_layout
    build_live_initrd()
    later = time.time() + 100
    os.utime(output, (later, later))

    assert _live_img_is_stale(output) is False
    assert build_live_initrd() == (output, False)

    staging = tmp_path / "stale-overlay"
    (staging / "sbin").mkdir(parents=True)
    (staging / "sbin" / "dhclient").write_text("#!/bin/sh\n")
    _cpio_pack(staging, output, "stale")
    os.utime(output, (later, later))

    assert _live_img_is_stale(output) is True
    assert build_live_initrd() == (output, True)
    assert merged_usr_top_level(_cpio_entries(output)) == set()
