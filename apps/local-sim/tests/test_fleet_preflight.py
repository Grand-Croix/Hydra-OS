from __future__ import annotations

import subprocess
import types

import pytest
from local import fleet as fleet_mod


class _RecordingLog:
    def __init__(self) -> None:
        self.warnings: list[str] = []
        self.errors: list[str] = []

    def warn(self, msg: str) -> None:
        self.warnings.append(msg)

    def error(self, msg: str) -> None:
        self.errors.append(msg)

    def info(self, msg: str) -> None:
        pass

    def skip(self, msg: str) -> None:
        pass

    def detail(self, msg: str) -> None:
        pass

    def success(self, msg: str) -> None:
        pass


@pytest.fixture
def rec_log(monkeypatch):
    rec = _RecordingLog()
    monkeypatch.setattr(fleet_mod, "log", rec)
    return rec


def _completed(returncode: int, stderr: str = "") -> subprocess.CompletedProcess:
    return subprocess.CompletedProcess(args=[], returncode=returncode, stdout="", stderr=stderr)


def test_libvirt_probe_returns_the_stderr(monkeypatch):
    monkeypatch.setattr(fleet_mod, "run", lambda *a, **k: _completed(1, stderr="error: Permission denied\n"))
    reachable, err = fleet_mod._libvirt_probe()
    assert reachable is False
    assert err == "error: Permission denied"


def test_libvirt_probe_reports_reachable_on_exit_zero(monkeypatch):
    monkeypatch.setattr(fleet_mod, "run", lambda *a, **k: _completed(0))
    assert fleet_mod._libvirt_probe() == (True, "")


def test_libvirt_probe_asks_virsh_for_the_domain_list(monkeypatch):
    seen: list[tuple] = []

    def fake_run(*cmd, **kw):
        seen.append(cmd)
        return _completed(0)

    monkeypatch.setenv("LOCAL_VIRSH_BIN", "/nix/store/x-libvirt/bin/virsh")
    monkeypatch.setattr(fleet_mod, "run", fake_run)
    fleet_mod._libvirt_probe()
    assert seen[0][0] == "/nix/store/x-libvirt/bin/virsh"
    assert seen[0][-1] == "list"


@pytest.fixture
def libvirt_gid(monkeypatch):
    import grp

    monkeypatch.setattr(fleet_mod, "_libvirt_socket_group", lambda: "libvirt")
    monkeypatch.setattr(grp, "getgrnam", lambda name: types.SimpleNamespace(gr_gid=990, gr_name=name))
    return 990


def test_permission_denied_with_the_group_in_the_database_but_not_this_process_says_restart_the_stack(
    monkeypatch, libvirt_gid
):
    monkeypatch.setattr(fleet_mod.os, "getgroups", lambda: [1000])
    monkeypatch.setattr(fleet_mod.os, "getgrouplist", lambda user, gid: [1000, libvirt_gid])

    issue = fleet_mod._libvirt_issue("error: failed to connect to the socket: Permission denied", is_mac=False)

    assert "new login" in issue
    assert "task down && task up" in issue
    assert "recreate keeps the old groups" in issue
    assert "usermod" not in issue


def test_permission_denied_without_membership_still_names_usermod(monkeypatch, libvirt_gid):
    monkeypatch.setattr(fleet_mod.os, "getgroups", lambda: [1000])
    monkeypatch.setattr(fleet_mod.os, "getgrouplist", lambda user, gid: [1000])

    issue = fleet_mod._libvirt_issue("error: failed to connect to the socket: Permission denied", is_mac=False)

    assert "sudo usermod -aG libvirt $USER" in issue


def test_libvirt_group_membership_is_absent_for_a_group_the_database_lacks(monkeypatch):
    import grp

    def missing(name):
        raise KeyError(name)

    monkeypatch.setattr(grp, "getgrnam", missing)

    assert fleet_mod._libvirt_group_membership("libvirt") == "absent"


def test_libvirt_socket_group_falls_back_to_libvirt_without_a_socket(monkeypatch, tmp_path):
    monkeypatch.setenv("BROKK_LIBVIRT_SOCKETS", f"{tmp_path / 'libvirt-sock'} {tmp_path / 'virtqemud-sock'}")

    assert fleet_mod._libvirt_socket_group() == "libvirt"


def test_libvirt_socket_group_reads_the_first_present_socket(monkeypatch, tmp_path):
    import grp

    sock = tmp_path / "virtqemud-sock"
    sock.touch()
    monkeypatch.setenv("BROKK_LIBVIRT_SOCKETS", f"{tmp_path / 'libvirt-sock'} {sock}")
    monkeypatch.setattr(grp, "getgrgid", lambda gid: types.SimpleNamespace(gr_name=f"g{gid}"))

    assert fleet_mod._libvirt_socket_group() == f"g{sock.stat().st_gid}"


def test_permission_denied_names_the_libvirt_group_not_a_stopped_daemon(monkeypatch, libvirt_gid):
    monkeypatch.setattr(fleet_mod.os, "getgroups", lambda: [1000])
    monkeypatch.setattr(fleet_mod.os, "getgrouplist", lambda user, gid: [1000])
    issue = fleet_mod._libvirt_issue("error: failed to connect to the socket: Permission denied", is_mac=False)
    assert "libvirt" in issue
    assert "permission denied" in issue.lower()
    assert "sudo systemctl start libvirtd" not in issue


def test_socket_missing_yields_the_start_hint():
    err = "error: Failed to connect socket to '/var/run/libvirt/virtqemud-sock': No such file or directory"
    issue = fleet_mod._libvirt_issue(err, is_mac=False)
    assert "sudo systemctl start libvirtd" in issue
    assert "No such file or directory" in issue


def test_socket_missing_yields_the_brew_hint_on_macos():
    issue = fleet_mod._libvirt_issue("error: No such file or directory", is_mac=True)
    assert "brew services start libvirt" in issue


def test_preflight_error_is_not_a_systemexit():
    assert issubclass(fleet_mod.PreflightError, RuntimeError)
    assert not issubclass(fleet_mod.PreflightError, SystemExit)


def test_preflight_raises_preflight_error_listing_the_issues(monkeypatch, rec_log):
    monkeypatch.setattr(fleet_mod, "host_os", lambda: "macos")
    monkeypatch.setattr(fleet_mod, "_libvirt_probe", lambda: (False, "error: Permission denied"))
    monkeypatch.setattr(fleet_mod, "report_accel_degradation", lambda *a, **k: None)

    with pytest.raises(fleet_mod.PreflightError) as exc:
        fleet_mod.preflight()

    assert "libvirt" in str(exc.value)
    assert rec_log.errors


def test_linux_missing_tool_hints_name_every_supported_package_manager(monkeypatch, rec_log):
    monkeypatch.setattr(fleet_mod, "host_os", lambda: "linux")
    monkeypatch.setattr("local.host_os.host_arch", lambda: "amd64")
    monkeypatch.setattr(fleet_mod.shutil, "which", lambda _tool: None)
    monkeypatch.setattr(fleet_mod, "_libvirt_probe", lambda: (True, ""))
    monkeypatch.setattr(fleet_mod, "_ensure_memlock", lambda _issues: None)
    monkeypatch.setattr(fleet_mod, "report_accel_degradation", lambda *a, **k: None)

    with pytest.raises(fleet_mod.PreflightError) as exc:
        fleet_mod.preflight()

    virsh = next(issue for issue in str(exc.value).split("; ") if "virsh not on PATH" in issue)
    assert "apt install libvirt-clients" in virsh
    assert "dnf install libvirt-client" in virsh
    assert "pacman -S libvirt" in virsh


def test_bm_preflight_raises_preflight_error(monkeypatch, rec_log):
    import types

    monkeypatch.setattr(fleet_mod, "iface_is_up", lambda _i: False)
    monkeypatch.setattr(fleet_mod, "iface_ipv4", lambda _i: None)
    fleet = types.SimpleNamespace(baremetal_raw=types.SimpleNamespace(iface="eno1"))

    with pytest.raises(fleet_mod.PreflightError):
        fleet_mod.bm_preflight(fleet)


def test_preflight_error_reaches_the_progress_stamp(monkeypatch):
    captured: list[str] = []
    monkeypatch.setattr(fleet_mod.progress, "error", lambda msg: captured.append(msg))

    @fleet_mod._records_failure("fleet up failed")
    def boom():
        raise fleet_mod.PreflightError("preflight failed: libvirt not reachable")

    with pytest.raises(fleet_mod.PreflightError):
        boom()

    assert captured == ["fleet up failed: preflight failed: libvirt not reachable"]


@pytest.mark.parametrize("message", ["1", "", "   "])
def test_records_failure_never_stamps_a_numeric_or_empty_detail(monkeypatch, message):
    captured: list[str] = []
    monkeypatch.setattr(fleet_mod.progress, "error", lambda msg: captured.append(msg))

    @fleet_mod._records_failure("fleet up failed")
    def boom():
        raise RuntimeError(message)

    with pytest.raises(RuntimeError):
        boom()

    assert captured == ["fleet up failed: see the fleet:init log for the failing step"]


def test_main_maps_preflight_error_to_rc_1_and_leaves_logging_to_the_raiser(monkeypatch, rec_log):
    def boom(_args):
        raise fleet_mod.PreflightError("preflight failed: libvirt not reachable")

    monkeypatch.setattr("sys.argv", ["fleet", "up"])
    monkeypatch.setattr(fleet_mod, "cmd_up", boom)

    assert fleet_mod.main() == 1
    assert not any("libvirt not reachable" in e for e in rec_log.errors)


def test_preflight_names_a_missing_virsh_instead_of_crashing_on_the_libvirt_probe(monkeypatch, tmp_path, rec_log):
    monkeypatch.setenv("PATH", str(tmp_path))
    monkeypatch.setattr(fleet_mod, "host_os", lambda: "linux")
    monkeypatch.setattr(fleet_mod, "_ensure_memlock", lambda _issues: None)
    monkeypatch.setattr(fleet_mod, "report_accel_degradation", lambda *a, **k: None)

    with pytest.raises(fleet_mod.PreflightError) as exc:
        fleet_mod.preflight()

    assert any(e.startswith("virsh not on PATH (apt install libvirt-clients") for e in rec_log.errors)
    assert "virsh not on PATH" in str(exc.value)
    assert not any("libvirt not reachable" in e for e in rec_log.errors)
