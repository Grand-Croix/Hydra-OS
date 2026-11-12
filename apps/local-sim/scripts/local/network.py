"""Host networking plumbing: bootptab (static MAC->IP for vmnet's bootpd),
BMC-plane loopback aliases, orphan-NIC recovery, and the Linux L2 data-plane
bridge. A leaf module — must not import from local.fleet.
"""

from __future__ import annotations

import ipaddress
import re
import subprocess
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from local import host_ledger
from local.config import get_settings
from local.host_ledger import LedgerEntry
from local.host_os import host_os
from local.logger import log
from local.process_utils import _slot_owns_domain, run, sudo_priv, virsh
from local.render import render_bootptab_section
from local.schema import Fleet

# ===== bootptab (static MAC→IP for vmnet's bootpd, fallback only) =====

BOOTPTAB_PATH = Path("/etc/bootptab")


def bootptab_marker(slot: int) -> str:
    return f"brokkr-slot-{slot}"


def write_bootptab(fleet: Fleet) -> None:
    """Pin each fleet node's data-plane IP via macOS bootpd static bindings.

    Fallback only — normal operation uses the static netplan in ``device.netplan``
    and no DHCP fires; bootpd consults ``/etc/bootptab`` only if one does.

    Writes only this slot's marker section so concurrent stacks share /etc/bootptab.
    """
    settings = get_settings()
    section = render_bootptab_section(fleet, settings.sim.slot)
    log.info(
        f"write {BOOTPTAB_PATH} section {bootptab_marker(settings.sim.slot)} "
        f"(data plane {fleet.network.cidr} — static data_mac→IP for sim nodes)"
    )
    # stage under the sim's run dir (inside $HOME) so the helper's bootptab-install passes its
    # under-home check — the system $TMPDIR is outside $HOME (e.g. /var/folders on macOS).
    run_dir = settings.state.run_dir
    run_dir.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", delete=False, dir=run_dir, prefix="local-bootptab-") as tmp:
        tmp.write(section)
        tmp_path = tmp.name
    try:
        sudo_priv("bootptab-section-install", bootptab_marker(settings.sim.slot), tmp_path)
    finally:
        Path(tmp_path).unlink(missing_ok=True)


def remove_bootptab() -> None:
    if not BOOTPTAB_PATH.exists():
        return
    marker = bootptab_marker(get_settings().sim.slot)
    log.info(f"remove {BOOTPTAB_PATH} section {marker}")
    sudo_priv("bootptab-section-remove", marker, check=False)


def bootptab_section_present() -> bool:
    """Whether this slot's marker section is in /etc/bootptab — the file existing is not enough
    once concurrent stacks each own a section of it."""
    try:
        return f"# >>> {bootptab_marker(get_settings().sim.slot)}" in BOOTPTAB_PATH.read_text()
    except OSError:
        return False


def _priv_delete(entry: LedgerEntry, verb: str, *args: str) -> bool:
    """Run a privileged delete without aborting teardown on a failure. The entry leaves the ledger only
    on success; a failure is logged with the command and stderr and keeps it for the next sweep."""
    res = sudo_priv(verb, *args, check=False, capture=True)
    if res.returncode == 0:
        host_ledger.forget(entry)
        return True
    log_priv_failure(verb, args, res)
    return False


def log_priv_failure(verb: str, args: tuple[str, ...], res: subprocess.CompletedProcess) -> None:
    log.warn(f"{verb} {' '.join(args)} failed (exit {res.returncode}): {(res.stderr or '').strip() or 'no stderr'}")


# ===== loopback alias IPs for the BMC plane =====
# BMC-plane IPs are host-loopback aliases (lo/lo0) so ipmi_sim/sushy traffic never leaves the box.


def _lo_iface() -> str:
    """Return the loopback interface name for the host OS."""
    return "lo0" if host_os() == "macos" else "lo"


def iface_addrs(iface: str) -> str:
    """Return an interface's current addresses as a string (best-effort, for grep)."""
    if host_os() == "macos":
        return run("ifconfig", iface, capture=True, check=False).stdout
    return run("ip", "-4", "addr", "show", "dev", iface, capture=True, check=False).stdout


def _lo_addrs() -> str:
    return iface_addrs(_lo_iface())


def add_lo_alias(ip: str) -> None:
    """Add ``ip/32`` as an alias on the host loopback iface if not already present."""
    if f"inet {ip} " in _lo_addrs() or f"inet {ip}/" in _lo_addrs():
        return
    iface = _lo_iface()
    log.info(f"alias {ip}/32 on {iface} (BMC plane — ipmi_sim binds here, never leaves the host)")
    host_ledger.record(LedgerEntry("lo-alias", ip))
    sudo_priv("lo-add", ip)


def remove_lo_alias(ip: str) -> bool:
    """Remove a loopback alias; True when the host no longer carries it."""
    entry = LedgerEntry("lo-alias", ip)
    if f"inet {ip} " not in _lo_addrs() and f"inet {ip}/" not in _lo_addrs():
        host_ledger.forget(entry)
        return True
    iface = _lo_iface()
    log.info(f"remove {iface} alias {ip}")
    return _priv_delete(entry, "lo-del", ip)


add_lo0_alias = add_lo_alias
remove_lo0_alias = remove_lo_alias


def lo_aliases() -> list[str]:
    """Every IPv4 address on the host loopback iface, ``127.0.0.1`` included."""
    return re.findall(r"inet (?:addr:)?(\d+\.\d+\.\d+\.\d+)", _lo_addrs())


def bmc_lo_aliases(bmc_cidr: str) -> list[str]:
    """Loopback alias IPs in the BMC plane (incl. orphans from removed nodes)."""
    net = ipaddress.ip_network(bmc_cidr, strict=False)
    return [ip for ip in lo_aliases() if ipaddress.ip_address(ip) in net]


def add_bmc_reject_route(bmc_cidr: str) -> None:
    """Reject the whole BMC plane at the host so a subnet scan fails fast on the unaliased
    addresses instead of forwarding them to the LAN gateway; the ``/32`` loopback aliases are
    more specific and keep winning. Idempotent: the helper rewrites an existing route in place."""
    cidr = str(ipaddress.ip_network(bmc_cidr, strict=False))
    log.info(f"reject route {cidr} (BMC plane — unaliased addresses fail fast, never leave the host)")
    host_ledger.record(LedgerEntry("bmc-route", cidr))
    sudo_priv("bmc-route-add", cidr)


def remove_bmc_reject_route(bmc_cidr: str) -> bool:
    """Remove a BMC reject route; True when the host no longer carries it. Deleting an absent route
    fails, so a failure is re-read against the route table before it counts."""
    cidr = str(ipaddress.ip_network(bmc_cidr, strict=False))
    entry = LedgerEntry("bmc-route", cidr)
    log.info(f"remove reject route {cidr}")
    res = sudo_priv("bmc-route-del", cidr, check=False, capture=True)
    if res.returncode == 0 or cidr not in reject_routes():
        host_ledger.forget(entry)
        return True
    log_priv_failure("bmc-route-del", (cidr,), res)
    return False


def reject_routes() -> list[str]:
    """The host's reject routes as normalized IPv4 networks (sudo-free); on a sim host
    :func:`add_bmc_reject_route` writes them."""
    if host_os() == "macos":
        out = run("netstat", "-rn", "-f", "inet", capture=True, check=False).stdout
        dests = [cols[0] for cols in (line.split() for line in out.splitlines()) if len(cols) >= 3 and "R" in cols[2]]
    else:
        out = run("ip", "-4", "route", "show", "type", "unreachable", capture=True, check=False).stdout
        dests = [line.split()[1] for line in out.splitlines() if line.startswith("unreachable ")]
    return [net for dest in dests if (net := _route_network(dest))]


def _route_network(dest: str) -> str | None:
    """A route destination as a network. BSD ``netstat`` drops trailing zero octets
    (``192.168.105``, ``10.20/16``), and a destination printed without a mask spans the octets shown."""
    addr, _, plen = dest.partition("/")
    octets = addr.split(".")
    padded = ".".join((octets + ["0"] * 4)[:4])
    try:
        return str(ipaddress.ip_network(f"{padded}/{plen or 8 * len(octets)}", strict=False))
    except ValueError:
        return None


def _recover_orphaned_nics(restarted: list[str]) -> list[str]:
    """Destroy + return pre-reconnect VMs wired to a socket_vmnet inode that was replaced
    when its daemon bounced (the caller reboots them onto the live socket); skips any VM
    whose running XML already carries ``reconnect-ms=`` (qemu re-attaches on its own) and any
    domain this slot does not own."""
    downed: list[str] = []
    for name in restarted:
        if virsh("domstate", name, check=False, capture=True).stdout.strip() != "running":
            continue
        if not _slot_owns_domain(name):
            continue
        xml = virsh("dumpxml", name, check=False, capture=True).stdout
        if "reconnect-ms=" in xml:
            continue
        log.info(f"socket_vmnet for {name} was restarted under a pre-reconnect VM — power-cycling to re-attach its NIC")
        virsh("destroy", name, check=False, capture=True)
        downed.append(name)
    return downed


def _data_plane_gateway(cidr: str) -> str:
    """The bridge's own address: the data plane's first host."""
    return str(ipaddress.ip_network(cidr, strict=False).network_address + 1)


def ensure_data_plane_bridge(fleet: Fleet) -> None:
    """Linux only — create the flat L2 data-plane bridge ``br-brokkr``"""
    data_bridge = get_settings().paths.data_bridge
    cidr = ipaddress.ip_network(fleet.network.cidr, strict=False)
    gw_ip = _data_plane_gateway(fleet.network.cidr)
    log.info(f"ensure L2 data-plane bridge {data_bridge} ({gw_ip}/{cidr.prefixlen})")
    sudo_priv("bridge-ensure", data_bridge, gw_ip, str(cidr.prefixlen))
    log.info(f"ensure NAT for {cidr} out the host gateway")
    host_ledger.record(LedgerEntry("bridge-nat", str(cidr), data_bridge))
    sudo_priv("bridge-nat", data_bridge, str(cidr))


def remove_bridge_nat(bridge: str, cidr: str) -> bool:
    """Linux only — remove one (bridge, cidr) pair's NAT and FORWARD rules; True once the host carries none."""
    log.info(f"remove NAT for {cidr} on {bridge}")
    return _priv_delete(LedgerEntry("bridge-nat", cidr, bridge), "nat-del", bridge, cidr)


def data_plane_bridge_present(cidr: str) -> bool:
    """Linux only — whether the data-plane bridge exists and carries its gateway address."""
    return f"inet {_data_plane_gateway(cidr)}/" in iface_addrs(get_settings().paths.data_bridge)


def detached_data_plane_taps(bridge: str, domains: list[str], sys_net: Path = Path("/sys/class/net")) -> list[str]:
    """Linux only — the taps libvirt wired to ``bridge`` for ``domains`` that the kernel no longer
    enslaves to it. Deleting a bridge frees its ports, and recreating it does not take them back.
    A shut-off domain lists '-' as its interface and is skipped."""
    detached: list[str] = []
    for dom in domains:
        out = virsh("domiflist", dom, check=False, capture=True).stdout
        for cols in (line.split() for line in out.splitlines()):
            if len(cols) < 3 or cols[2] != bridge or cols[0] == "-" or not (sys_net / cols[0]).is_dir():
                continue
            master = sys_net / cols[0] / "master"
            if not master.exists() or master.resolve().name != bridge:
                detached.append(cols[0])
    return detached


def attach_data_plane_tap(bridge: str, tap: str) -> None:
    """Linux only — re-enslave a running guest's tap to the data-plane bridge, with no power cycle."""
    log.info(f"re-attach {tap} to {bridge}")
    res = sudo_priv("bridge-attach", bridge, tap, check=False, capture=True)
    if res.returncode != 0:
        log_priv_failure("bridge-attach", (bridge, tap), res)


NAT_CHECK_ABSENT = 3


def data_plane_nat_present(cidr: str) -> bool | None:
    """Linux only — whether the data plane's MASQUERADE rule is installed, or None when it cannot be
    checked. ``iptables -C`` needs root, so the probe runs the helper's read-only ``nat-check`` under
    ``sudo -n``: verify must never prompt, and a refused sudo (exit 1) is not an absent rule."""
    net = str(ipaddress.ip_network(cidr, strict=False))
    res = run("sudo", "-n", str(get_settings().paths.sim_priv_bin), "nat-check", net, capture=True, check=False)
    if res.returncode == 0:
        return True
    return False if res.returncode == NAT_CHECK_ABSENT else None


@dataclass(frozen=True)
class NatRule:
    """One rule of the shapes bridge-nat installs: the data plane's MASQUERADE, its scoped FORWARD
    accept, and the bridge's RELATED,ESTABLISHED return accept."""

    shape: Literal["masquerade", "forward-accept", "forward-related"]
    bridge: str | None
    cidr: str | None


_BR = r"(br-[A-Za-z0-9_-]+)"
_NET = r"(\d+\.\d+\.\d+\.\d+(?:/\d+)?)"
_MASQUERADE = re.compile(rf"-A POSTROUTING -s {_NET} ! -d {_NET} -j MASQUERADE")
_FORWARD_ACCEPT = (
    re.compile(rf"-A FORWARD -s {_NET} -i {_BR} -j ACCEPT"),
    re.compile(rf"-A FORWARD -i {_BR} -s {_NET} -j ACCEPT"),
)
_FORWARD_RELATED = re.compile(rf"-A FORWARD -o {_BR} -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT")


def parse_nat_rules(text: str) -> list[NatRule]:
    """The bridge-nat shapes in ``iptables -S`` output; every other rule is dropped. A masquerade carries no
    bridge, so a libvirt or host rule of the same shape still parses: the stale check owns it only when a
    br-brokkr(-sN) forward accept or a ledgered bridge-nat shares its cidr."""
    rules: list[NatRule] = []
    for line in (raw.strip() for raw in text.splitlines()):
        if (m := _MASQUERADE.fullmatch(line)) and _normalized(m.group(1)) == _normalized(m.group(2)):
            rules.append(NatRule("masquerade", None, _normalized(m.group(1))))
        elif m := _FORWARD_ACCEPT[0].fullmatch(line):
            rules.append(NatRule("forward-accept", m.group(2), _normalized(m.group(1))))
        elif m := _FORWARD_ACCEPT[1].fullmatch(line):
            rules.append(NatRule("forward-accept", m.group(1), _normalized(m.group(2))))
        elif m := _FORWARD_RELATED.fullmatch(line):
            rules.append(NatRule("forward-related", m.group(1), None))
    return rules


def _normalized(net: str) -> str:
    return str(ipaddress.ip_network(net, strict=False))


def nat_rules() -> list[NatRule] | None:
    """Linux only — the host's bridge-nat-shaped rules, or None when they cannot be read. Listing needs root,
    so the helper's read-only ``nat-list`` runs under ``sudo -n``: verify never prompts."""
    res = run("sudo", "-n", str(get_settings().paths.sim_priv_bin), "nat-list", capture=True, check=False)
    return parse_nat_rules(res.stdout) if res.returncode == 0 else None
