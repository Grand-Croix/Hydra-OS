from __future__ import annotations

import io
import subprocess
import time
import types
from subprocess import CalledProcessError

import pytest
from local import prefetch, pxe
from local.logger import Logger


def _capture_log(monkeypatch) -> io.StringIO:
    out = io.StringIO()
    monkeypatch.setattr(prefetch, "log", Logger(stdout=out, stderr=out))
    return out


def _fake_run(returncode: int):
    def fake(*cmd, check: bool = True, capture: bool = False, **kw):
        fake.calls.append([str(c) for c in cmd])
        return subprocess.CompletedProcess(fake.calls[-1], returncode, stdout="", stderr="")

    fake.calls: list[list[str]] = []
    return fake


def _prefetch_env(tmp_path, monkeypatch):
    settings = types.SimpleNamespace(state=types.SimpleNamespace(boot_artifact_root=tmp_path))
    monkeypatch.setattr(prefetch, "get_settings", lambda: settings)
    monkeypatch.setattr(prefetch, "zone_endpoint", lambda _o=0: "http://127.0.0.1:8000")
    node = types.SimpleNamespace(name="cpu-1", arch="arm64")
    boot_dir = tmp_path / node.arch
    boot_dir.mkdir(parents=True, exist_ok=True)
    return node, boot_dir / "brokkr-discovery-dev-1.img"


def test_discovery_prefetch_warms_the_spoke_with_a_single_head_request(tmp_path, monkeypatch):
    node, target = _prefetch_env(tmp_path, monkeypatch)
    calls = _fake_run(0)
    monkeypatch.setattr(prefetch, "run", calls)
    out = _capture_log(monkeypatch)

    assert prefetch.prefetch_node_discovery_initrd(node, "dev-1") is None
    assert len(calls.calls) == 1
    assert "-I" in calls.calls[0]
    assert calls.calls[0][-3:] == ["-o", "/dev/null", f"http://127.0.0.1:8000/api/initrd/{target.name}"]
    assert out.getvalue() == ""


def test_discovery_prefetch_targets_the_zone_spoke(tmp_path, monkeypatch):
    node, target = _prefetch_env(tmp_path, monkeypatch)
    monkeypatch.setattr(prefetch, "zone_endpoint", lambda o=0: f"http://127.0.0.1:{8000 + o}")
    calls = _fake_run(0)
    monkeypatch.setattr(prefetch, "run", calls)

    prefetch.prefetch_node_discovery_initrd(node, "dev-1", 2)

    assert calls.calls[0][-1] == f"http://127.0.0.1:8002/api/initrd/{target.name}"


def test_discovery_prefetch_never_keeps_a_host_copy_of_the_image(tmp_path, monkeypatch):
    node, target = _prefetch_env(tmp_path, monkeypatch)
    target.write_bytes(b"older-prefetched-image")
    monkeypatch.setattr(prefetch, "run", _fake_run(0))

    prefetch.prefetch_node_discovery_initrd(node, "dev-1")

    assert not target.exists()


def test_discovery_prefetch_warns_and_continues_when_the_spoke_is_unreachable(tmp_path, monkeypatch):
    node, target = _prefetch_env(tmp_path, monkeypatch)
    target.write_bytes(b"older-prefetched-image")
    calls = _fake_run(7)
    monkeypatch.setattr(prefetch, "run", calls)
    out = _capture_log(monkeypatch)

    assert prefetch.prefetch_node_discovery_initrd(node, "dev-1") is None
    assert not target.exists()
    assert len(calls.calls) == 1
    assert "spoke unreachable" in out.getvalue()
    assert "iPXE boot" in out.getvalue()


@pytest.mark.parametrize("returncode", [22, 28])
def test_discovery_prefetch_raises_when_the_spoke_answers_with_an_error_or_stalls(tmp_path, monkeypatch, returncode):
    node, _ = _prefetch_env(tmp_path, monkeypatch)
    monkeypatch.setattr(prefetch, "run", _fake_run(returncode))
    with pytest.raises(RuntimeError, match=r"spoke could not serve brokkr-discovery-dev-1\.img for cpu-1"):
        prefetch.prefetch_node_discovery_initrd(node, "dev-1")


def test_warm_spoke_cache_raises_spoke_unreachable_on_a_refused_connection(monkeypatch):
    monkeypatch.setattr(prefetch, "run", _fake_run(7))
    with pytest.raises(prefetch.SpokeUnreachableError):
        prefetch.warm_spoke_cache("http://spoke/x.img")


def test_warm_spoke_cache_raises_called_process_error_on_an_http_error(monkeypatch):
    monkeypatch.setattr(prefetch, "run", _fake_run(22))
    with pytest.raises(CalledProcessError) as excinfo:
        prefetch.warm_spoke_cache("http://spoke/x.img")
    assert not isinstance(excinfo.value, prefetch.SpokeUnreachableError)


def _fleet_one_zone():
    node = types.SimpleNamespace(name="cpu-1", arch="x86_64", zone="sim-zone")
    network = types.SimpleNamespace(cidr="192.168.200.0/24")
    return types.SimpleNamespace(nodes=[node], network=network, zone_port_ordinal=lambda _z: 0)


def _fleet_two_zones():
    nodes = [
        types.SimpleNamespace(name="cpu-1", arch="x86_64", zone="sim-zone"),
        types.SimpleNamespace(name="cpu-2", arch="x86_64", zone="sim-zone-1"),
    ]
    network = types.SimpleNamespace(cidr="192.168.200.0/24")
    ordinals = {"sim-zone": 0, "sim-zone-1": 1}
    return types.SimpleNamespace(nodes=nodes, network=network, zone_port_ordinal=lambda z: ordinals[z])


def _loopback_bridge_endpoint(monkeypatch):
    settings = types.SimpleNamespace(bridge=types.SimpleNamespace(endpoint="http://127.0.0.1:8000"))
    monkeypatch.setattr(pxe, "get_settings", lambda: settings)


def test_wait_for_spoke_probes_health_on_the_gateway_the_guests_use_not_loopback(monkeypatch):
    _loopback_bridge_endpoint(monkeypatch)
    calls: list[str] = []
    monkeypatch.setattr(prefetch, "_spoke_answers", lambda url: calls.append(url) or True)
    slept: list[int] = []
    monkeypatch.setattr(prefetch.time, "sleep", lambda d: slept.append(d))

    assert prefetch.wait_for_spoke(_fleet_one_zone()) is True
    assert calls == ["http://192.168.200.1:8000/api/health"]
    assert slept == []


def test_wait_for_spoke_probes_every_zone_on_its_own_spoke_port(monkeypatch):
    _loopback_bridge_endpoint(monkeypatch)
    calls: list[str] = []
    monkeypatch.setattr(prefetch, "_spoke_answers", lambda url: calls.append(url) or True)
    monkeypatch.setattr(prefetch.time, "sleep", lambda _d: None)

    assert prefetch.wait_for_spoke(_fleet_two_zones()) is True
    assert calls == ["http://192.168.200.1:8000/api/health", "http://192.168.200.1:8001/api/health"]


def test_wait_for_spoke_logs_the_time_of_the_first_answer(monkeypatch):
    out = _capture_log(monkeypatch)
    _loopback_bridge_endpoint(monkeypatch)
    answers = iter([False, True])
    monkeypatch.setattr(prefetch, "_spoke_answers", lambda _url: next(answers))
    slept: list[int] = []
    monkeypatch.setattr(prefetch.time, "sleep", lambda d: slept.append(d))
    monkeypatch.setattr(prefetch.time, "gmtime", lambda: time.struct_time((2026, 9, 23, 0, 27, 5, 2, 266, 0)))

    assert prefetch.wait_for_spoke(_fleet_one_zone()) is True
    assert slept == [3]
    assert "spoke answered http://192.168.200.1:8000/api/health at 00:27:05Z" in out.getvalue()


def test_wait_for_spoke_gives_up_and_names_the_gateway_address(monkeypatch):
    out = _capture_log(monkeypatch)
    _loopback_bridge_endpoint(monkeypatch)
    monkeypatch.setattr(prefetch, "_spoke_answers", lambda _url: False)
    monkeypatch.setattr(prefetch.time, "sleep", lambda _d: None)

    assert prefetch.wait_for_spoke(_fleet_one_zone(), tries=3, delay=1) is False
    text = out.getvalue()
    assert "spoke did not answer http://192.168.200.1:8000/api/health" in text
    assert "data-plane gateway address" in text


def test_wait_for_spoke_on_host_probes_the_inventory_over_the_host_endpoint(monkeypatch):
    monkeypatch.setattr(prefetch, "zone_endpoint", lambda _o=0: "http://127.0.0.1:8000")
    calls: list[str] = []
    monkeypatch.setattr(prefetch, "_spoke_answers", lambda url: calls.append(url) or True)
    slept: list[int] = []
    monkeypatch.setattr(prefetch.time, "sleep", lambda d: slept.append(d))

    assert prefetch.wait_for_spoke_on_host(_fleet_one_zone()) is True
    assert calls == ["http://127.0.0.1:8000/api/discovery/inventory"]
    assert slept == []


def test_wait_for_spoke_on_host_gives_up_and_names_the_spoke(monkeypatch):
    out = _capture_log(monkeypatch)
    monkeypatch.setattr(prefetch, "zone_endpoint", lambda _o=0: "http://127.0.0.1:8000")
    monkeypatch.setattr(prefetch, "_spoke_answers", lambda _url: False)
    monkeypatch.setattr(prefetch.time, "sleep", lambda _d: None)

    assert prefetch.wait_for_spoke_on_host(_fleet_one_zone(), tries=3, delay=1) is False
    assert "is the spoke process running?" in out.getvalue()


def test_unreachable_spoke_reports_the_spoke_not_the_asset_origin(monkeypatch):
    out = _capture_log(monkeypatch)
    monkeypatch.setattr(prefetch, "zone_endpoint", lambda _o=0: "http://127.0.0.1:8000")

    def boom(_url):
        raise RuntimeError("connection refused")

    monkeypatch.setattr(prefetch, "_fetch_inventory", boom)

    prefetch.assert_discovery_images_served(_fleet_one_zone())

    text = out.getvalue()
    assert "the spoke is not answering" in text
    assert "DISCOVERY_BASE_URL" not in text


def test_spoke_liveness_probe_does_not_use_the_retrying_curl(monkeypatch):
    seen: list[list[str]] = []

    def fake(*cmd, check: bool = True, capture: bool = False, **kw):
        seen.append([str(c) for c in cmd])
        return subprocess.CompletedProcess(seen[-1], 7, stdout="", stderr="")

    monkeypatch.setattr(prefetch, "run", fake)

    assert prefetch._spoke_answers("http://127.0.0.1:8000/api/discovery/inventory") is False
    assert "--retry" not in seen[0]
    assert "--max-time" in seen[0] and seen[0][seen[0].index("--max-time") + 1] == "3"
