from __future__ import annotations

import ipaddress
import json
import re

import redis
import yaml

# never import local.fleet here: fleet imports this module and reset_device imports fleet
from local.derived import sim_device_uuid
from local.schema import Fleet
from local.zones import BRIDGE_ORDINAL_BASE, zone_uuid

# a node recreated at a retired position re-owns the same MAC pointer, so DEL only while the value is still ours
CAS_DELETE_LUA = "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0"

# hub-published atoms only (the hub's redis-keys.ts builders); bridge-owned device:{id}:* keys stay
MANAGED_SUFFIXES: tuple[str, ...] = (
    "device_record",
    "data",
    "pointers",
    "config:netplan:live",
    "config:netplan:deploy",
    *(f"secrets:{purpose}:{kind}" for purpose in ("bmc", "console") for kind in ("user", "key", "token", "cert")),
)
NETPLAN_SUFFIXES: tuple[str, ...] = tuple(s for s in MANAGED_SUFFIXES if s.startswith("config:netplan:"))

# sim ids are all-digit tails (derived.sim_device_uuid / zones.bridge_device_uuid); uuid5 ids never match
SIM_DEVICE_GLOB = "*:device:00000000-0000-0000-0000-????????????:*"
_SIM_DEVICE_KEY = re.compile(
    r"^(?P<zone>[^:]+):device:(?P<id>00000000-0000-0000-0000-(?P<ordinal>\d{12})):(?P<suffix>.+)$"
)
_SCAN_COUNT = 1000


def _text(value: bytes | str) -> str:
    """Normalize a Redis reply so the module reads the same under a bytes-mode or a decoding client."""
    return value.decode() if isinstance(value, bytes) else value


def live_seeded_atoms(fleet: Fleet) -> set[tuple[str, str]]:
    """The ``(zone id, device id)`` pairs the seed writes hub rows for, keyed as ``50``/``51`` key them."""
    return {
        (zone_uuid(fleet.zone_for(n.zone).index), sim_device_uuid(i))
        for i, n in enumerate(fleet.nodes)
        if n.seeded_in_hub
    }


def scan_retired_sim_devices(r: redis.Redis, live: set[tuple[str, str]]) -> list[tuple[str, str]]:
    """Sim-numbered devices with a managed atom in Redis that the desired fleet does not seed.

    Set-wise like the SQL prune: anchored on every managed suffix (not only ``device_record``) so a
    pointers array stranded by an earlier reset is retired too; bridge ordinals are excluded.
    """
    retired: set[tuple[str, str]] = set()
    for key in r.scan_iter(match=SIM_DEVICE_GLOB, count=_SCAN_COUNT):
        match = _SIM_DEVICE_KEY.match(_text(key))
        if match is None or match["suffix"] not in MANAGED_SUFFIXES:
            continue
        if int(match["ordinal"]) >= BRIDGE_ORDINAL_BASE:
            continue
        pair = (match["zone"], match["id"])
        if pair not in live:
            retired.add(pair)
    return sorted(retired)


def withdraw_device_atoms(
    r: redis.Redis, zone_id: str, device_id: str, suffixes: tuple[str, ...] = MANAGED_SUFFIXES
) -> dict[str, int]:
    """Tear down one device's hub-published atoms, or only ``suffixes`` of them: pointers first by
    compare-and-delete (when ``pointers`` is among them), then the rest.

    Pointers go first so a crash between the two steps leaves the tracking array for the next pass.
    """
    prefix = f"{zone_id}:device:{device_id}:"
    pointers_deleted = 0
    if "pointers" in suffixes:
        for key in _pointer_keys(r, zone_id, f"{prefix}pointers", device_id):
            pointers_deleted += int(r.eval(CAS_DELETE_LUA, 1, key, device_id))
    atoms_deleted = int(r.delete(*(f"{prefix}{suffix}" for suffix in suffixes)))
    return {"pointers_deleted": pointers_deleted, "atoms_deleted": atoms_deleted}


def stale_netplan_suffixes(r: redis.Redis, zone_id: str, device_id: str, cidr: str) -> tuple[str, ...]:
    """The device's ``config:netplan:*`` suffixes whose atom carries an interface address outside ``cidr``
    or cannot be read as an ``ok`` netplan envelope; absent atoms are not named."""
    net = ipaddress.ip_network(cidr, strict=False)
    prefix = f"{zone_id}:device:{device_id}:"
    return tuple(
        suffix
        for suffix in NETPLAN_SUFFIXES
        if (raw := r.get(f"{prefix}{suffix}")) is not None and not _netplan_within(_text(raw), net)
    )


def _netplan_within(raw: str, net: ipaddress.IPv4Network | ipaddress.IPv6Network) -> bool:
    """Whether every interface address in a netplan atom's YAML lies inside ``net`` (nameservers excluded)."""
    try:
        envelope = json.loads(raw)
        if envelope.get("status") != "ok":
            return False
        sections = yaml.safe_load(envelope["value"]["yaml"])["network"].values()
        for interface in (i for s in sections if isinstance(s, dict) for i in s.values() if isinstance(i, dict)):
            addresses = interface.get("addresses", [])
            if not isinstance(addresses, list):
                return False
            for address in addresses:
                if not isinstance(address, str) or ipaddress.ip_interface(address).ip not in net:
                    return False
    except (ValueError, KeyError, TypeError, AttributeError, yaml.YAMLError):
        return False
    return True


def _pointer_keys(r: redis.Redis, zone_id: str, tracking_key: str, device_id: str) -> list[str]:
    """The tracked pointer keys (the hub's JSON array of unprefixed keys), else a sweep of the zone's
    lookup pointers valued with this id."""
    raw = r.get(tracking_key)
    if raw is not None:
        try:
            tracked = json.loads(_text(raw))
        except ValueError:
            tracked = None
        if isinstance(tracked, list) and all(isinstance(k, str) for k in tracked):
            return [f"{zone_id}:{k}" for k in tracked]
    swept: list[str] = []
    for key in r.scan_iter(match=f"{zone_id}:device:lookup:*", count=_SCAN_COUNT):
        name = _text(key)
        value = r.get(name)
        if value is not None and _text(value) == device_id:
            swept.append(name)
    return swept
