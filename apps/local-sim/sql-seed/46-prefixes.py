#!/usr/bin/env python
"""Generator: per-zone ``IpamPrefixVlanRole`` + ``Prefix`` rows (primary + management) → SQL.

The ``prefixRole`` slug (not the coarse ``IpamRole`` enum) is what the hub's netplan planner reads. The PRIMARY
prefix always carries a ``.1`` gateway address and a ``Gateway`` row (the planner's default route); should the bridge
presence reconciler have soft-deleted that address, every run revives it or re-points the ``Gateway`` row at its live
twin (see :func:`_gateway_heal_sql`). ``network.dhcp`` additionally sets ``dhcpMode=AUTHORITATIVE``, points
``Prefix.gatewayIpId`` at that address (the heal covers this pointer too, in that mode only) and adds a client pool;
off leaves ``dhcpMode`` NULL so the reconciler clears the atom. Zone 0's management prefix gets a harmless
``Gateway`` catalog fixture for admin CRUD testing. Resolves ``organizationId`` from the ``Zone`` row, so 46 > 45."""

from __future__ import annotations

import ipaddress
import uuid

from local.derived import LOCAL_NS, NODE_IP_BASE
from local.schema import require_fleet
from local.seed.overlay import on_conflict, prefix_uuid, removed_seed_keys, seed_key
from local.sqlemit import header, logs_to_stderr, q
from local.zones import IPAM_OWNER_INDEX, zone_uuid

# (slug, display name, IpamRole enum, Network field). The enum is set for
# parity with the hub catalog; the slug is what netplan actually consumes.
_ROLES = [
    ("primary", "Primary", "PRIMARY", "cidr"),
    ("management", "Management", "MANAGEMENT", "bmc_cidr"),
]


def _role_sql(slug: str, name: str) -> str:
    return f"""-- prefix/vlan role {slug}
INSERT INTO "IpamPrefixVlanRole" (id, name, slug, weight, "updatedAt")
VALUES (gen_random_uuid(), {q(name)}, {q(slug)}, 1000, NOW())
ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, "updatedAt" = NOW();
"""


def _gateway_ip_sql(gw_ip_id: str, gw_addr: str, prefixlen: int, zone_id: str) -> str:
    org = f'(SELECT "organizationId" FROM "Zone" WHERE id = {q(zone_id)})'
    return f"""-- Unattached gateway IP (no interface → not a reservation)
INSERT INTO "IpAddress" (id, address, status, "organizationId", "updatedAt")
VALUES ({q(gw_ip_id)}, {q(f"{gw_addr}/{prefixlen}")}::inet, 'ACTIVE'::"IpStatus", {org}, NOW())
ON CONFLICT (id) DO UPDATE SET
    address = EXCLUDED.address, status = EXCLUDED.status,
    "organizationId" = EXCLUDED."organizationId", "updatedAt" = NOW();
"""


def _legacy_gateway_delete_sql(gw_id: str, legacy_gw_ip_id: str) -> str:
    """Drop the rows a fleet seeded while the gateway was mode-gated still holds under the retired
    ``rendered-gw-ip`` seed string, so the ``.1`` insert below does not hit ``IpAddress_active_unique``.
    The ``Gateway`` goes first (its fk is ON DELETE RESTRICT) and only while it still points at the
    legacy address, so both statements are no-ops on default and dhcp fleets and after the first run."""
    return f"""-- converge a gateway seeded while it was gated behind rendered_netplan (no-op otherwise)
DELETE FROM "Gateway" WHERE id = {q(gw_id)} AND "gatewayIpId" = {q(legacy_gw_ip_id)};
DELETE FROM "IpAddress" WHERE id = {q(legacy_gw_ip_id)};
"""


def _gateway_row_sql(gw_id: str, gw_ip_id: str, prefix_id: str) -> str:
    """A ``Gateway`` on a prefix.

    Two callers: the management-prefix fixture (admin CRUD testing only — IPMI interfaces are
    excluded from netplan by name), and the primary prefix, where it is load-bearing: it is the row
    the hub's planner resolves a default route from, so a device with no ``netplanOverride`` (a
    UI-onboarded commissioning node) renders a static config instead of the wildcard DHCP fallback.

    ``vrfId`` is written NULL here and re-pointed at the prefix's VRF by ``47-vrfs-vlan-groups``,
    which is what assigns prefixes a VRF in the first place. The planner matches gateway VRF against
    ``ip.vrfId ?? prefix.vrfId``, so leaving it NULL would silently yield no route.
    """
    return f"""-- Gateway on prefix {prefix_id}
INSERT INTO "Gateway" (id, "routingPriority", "vrfId", "gatewayIpId", "prefixId", "createdAt", "updatedAt")
VALUES ({q(gw_id)}, 100, NULL, {q(gw_ip_id)}, {q(prefix_id)}, NOW(), NOW())
ON CONFLICT (id) DO UPDATE SET
    "gatewayIpId" = EXCLUDED."gatewayIpId", "prefixId" = EXCLUDED."prefixId",
    "routingPriority" = EXCLUDED."routingPriority", "updatedAt" = NOW();
"""


def _gateway_heal_sql(gw_ip_id: str, gw_addr: str, gw_id: str, prefix_id: str, zone_id: str, *, dhcp: bool) -> str:
    """Converge the primary gateway after the bridge presence reconciler soft-deleted its address.

    The reconciler adopts the unattached ``.1`` row onto the bridge's data NIC and soft-deletes it
    with that NIC when a restart reports the NIC missing, so the ``Gateway`` row (and, in DHCP mode,
    ``Prefix.gatewayIpId``) dangles; once the NIC returns, a fresh live twin of the address appears
    that nothing references. The seed never deletes an address row: with no live twin it revives its
    own row, detached so the reconciler re-adopts it instead of minting another twin, and otherwise
    it re-points the ``Gateway`` row at the live twin. The ``Prefix`` pointer is re-pointed in DHCP
    mode only: static mode writes it NULL in :func:`_prefix_sql` the statement before, so there it
    can never dangle. Every statement is a no-op on a healthy fleet.
    """
    org = f'(SELECT "organizationId" FROM "Zone" WHERE id = {q(zone_id)})'
    live_twin = f"""SELECT id FROM "IpAddress" twin
    WHERE twin."organizationId" = {org}
        AND host(twin.address) = {q(gw_addr)} AND twin."deletedAt" IS NULL
    ORDER BY twin."createdAt" LIMIT 1"""
    statements = [
        "-- heal a gateway address the presence reconciler soft-deleted (no-op on a healthy fleet)",
        f"""UPDATE "IpAddress" SET "deletedAt" = NULL, "interfaceId" = NULL,
    "assignedObjectType" = NULL, "assignedObjectId" = NULL, "updatedAt" = NOW()
WHERE id = {q(gw_ip_id)} AND "deletedAt" IS NOT NULL
    AND NOT EXISTS ({live_twin});""",
        f"""UPDATE "Gateway" AS g SET "gatewayIpId" = twin.id, "updatedAt" = NOW()
FROM ({live_twin}) AS twin
WHERE g.id = {q(gw_id)}
    AND EXISTS (SELECT 1 FROM "IpAddress" dead WHERE dead.id = g."gatewayIpId" AND dead."deletedAt" IS NOT NULL);""",
    ]
    if dhcp:
        statements.append(
            f"""UPDATE "Prefix" AS p SET "gatewayIpId" = twin.id, "updatedAt" = NOW()
FROM ({live_twin}) AS twin
WHERE p.id = {q(prefix_id)}
    AND EXISTS (SELECT 1 FROM "IpAddress" dead WHERE dead.id = p."gatewayIpId" AND dead."deletedAt" IS NOT NULL);"""
        )
    return "\n".join(statements) + "\n"


_PREFIX_UPDATE = """    prefix = EXCLUDED.prefix, status = EXCLUDED.status, role = EXCLUDED.role,
    "organizationId" = EXCLUDED."organizationId", "zoneId" = EXCLUDED."zoneId",
    "prefixRoleId" = EXCLUDED."prefixRoleId",
    "dhcpMode" = EXCLUDED."dhcpMode", "gatewayIpId" = EXCLUDED."gatewayIpId",
    "updatedAt" = NOW()"""


def _prefix_sql(
    prefix_id: str,
    cidr: str,
    role_enum: str,
    slug: str,
    zone_id: str,
    *,
    dhcp: bool = False,
    gw_ip_id: str | None = None,
    removed: bool = False,
) -> str:
    org = f'(SELECT "organizationId" FROM "Zone" WHERE id = {q(zone_id)})'
    role_id = f'(SELECT id FROM "IpamPrefixVlanRole" WHERE slug = {q(slug)})'
    # DHCP columns always written (real on the DHCP primary; NULL otherwise) so toggling dhcp off
    # converges — dhcpMode NULL → reconciler clears the atom. DNS is bridge-derived (no hub column).
    dhcp_mode = "'AUTHORITATIVE'::\"DhcpMode\"" if dhcp else "NULL"
    gateway_ip = q(gw_ip_id) if (dhcp and gw_ip_id) else "NULL"
    label = " (DHCP AUTHORITATIVE)" if dhcp else ""
    return f"""-- {slug} prefix {cidr} → zone={zone_id}{label}
INSERT INTO "Prefix" (
    id, prefix, status, role,
    "organizationId", "zoneId", "prefixRoleId",
    "dhcpMode", "gatewayIpId",
    "createdAt", "updatedAt"
) VALUES (
    {q(prefix_id)}, {q(cidr)}::cidr, 'ACTIVE'::"PrefixStatus", {q(role_enum)}::"IpamRole",
    {org}, {q(zone_id)}, {role_id},
    {dhcp_mode}, {gateway_ip},
    NOW(), NOW()
)
{on_conflict(_PREFIX_UPDATE, removed=removed)}
"""


def _pool_sql(pool_id: str, prefix_id: str, start: str, end: str, zone_id: str) -> str:
    org = f'(SELECT "organizationId" FROM "Zone" WHERE id = {q(zone_id)})'
    return f"""-- DHCP dynamic pool for non-reserved clients (reservations derive from device eth0 IPs)
INSERT INTO "IpRange" (id, start, "end", status, "organizationId", "prefixId", "zoneId", "updatedAt")
VALUES ({q(pool_id)}, {q(start)}::inet, {q(end)}::inet, 'ACTIVE'::"IpRangeStatus",
    {org}, {q(prefix_id)}, {q(zone_id)}, NOW())
ON CONFLICT (id) DO UPDATE SET
    start = EXCLUDED.start, "end" = EXCLUDED."end", status = EXCLUDED.status,
    "organizationId" = EXCLUDED."organizationId", "prefixId" = EXCLUDED."prefixId",
    "zoneId" = EXCLUDED."zoneId", "updatedAt" = NOW();
"""


def _dhcp_pool_offsets(net: ipaddress.IPv4Network, node_count: int) -> tuple[int, int]:
    """DHCP pool offsets provably disjoint from device reservations (5-addr margin above the
    reservation block); raises ValueError if a 2-addr pool can't fit."""
    _DEVICE_BASE = NODE_IP_BASE
    _MARGIN = 5
    _POOL_SIZE = 50
    # Highest device reservation offset (0-based node index → offset 10+i).
    last_device_offset = _DEVICE_BASE + max(node_count - 1, 0)
    # Pool must start above the reservation block + margin.
    min_pool_start = last_device_offset + _MARGIN + 1
    # On wide subnets prefer starting at offset 200 (legacy position) for readability,
    # but never below the reservation-safe floor.
    pool_start_offset = max(min_pool_start, min(200, net.num_addresses - 3))
    pool_end_offset = min(pool_start_offset + _POOL_SIZE, net.num_addresses - 2)
    if pool_start_offset >= net.num_addresses - 2 or pool_end_offset <= pool_start_offset:
        raise ValueError(
            f"DHCP pool cannot fit in {net} with {node_count} device reservations "
            f"(last reservation at offset {last_device_offset}, "
            f"need at least offset {min_pool_start + 1} for a minimal pool) — "
            "use a wider data-plane CIDR or fewer nodes"
        )
    return pool_start_offset, pool_end_offset


def generate() -> str:
    fleet = require_fleet()
    network = fleet.network
    dhcp_enabled = network.dhcp
    node_count = len(fleet.nodes)

    out: list[str] = [header("46-prefixes.py"), "BEGIN;\n\n"]
    removed = removed_seed_keys()
    for slug, name, _enum, _key in _ROLES:
        out.append(_role_sql(slug, name))
    out.append("\n")
    # One pair of prefixes for the fleet, not one per zone: every zone shares network.cidr, and
    # Prefix_active_unique is (org, vrfId, prefix), so a row per zone is the same subnet twice.
    zid = zone_uuid(IPAM_OWNER_INDEX)
    for slug, _name, role_enum, net_field in _ROLES:
        cidr = getattr(network, net_field)
        prefix_id = prefix_uuid(zid, slug)
        prefix_removed = seed_key("prefix", IPAM_OWNER_INDEX, slug) in removed
        net = ipaddress.ip_network(cidr, strict=False)
        gw_addr = str(net.network_address + 1)
        if slug == "primary":
            # the seed strings are the rows' identity: a rename would insert a second .1 that
            # IpAddress_active_unique rejects on fleets seeded while the gateway was mode-gated
            gw_ip_id = str(uuid.uuid5(LOCAL_NS, f"dhcp-gw:{zid}"))
            gw_id = str(uuid.uuid5(LOCAL_NS, f"rendered-gw:{zid}"))
            legacy_gw_ip_id = str(uuid.uuid5(LOCAL_NS, f"rendered-gw-ip:{zid}"))
            out.append(_legacy_gateway_delete_sql(gw_id, legacy_gw_ip_id))
            out.append(_gateway_ip_sql(gw_ip_id, gw_addr, net.prefixlen, zid))
            out.append(
                _prefix_sql(
                    prefix_id, cidr, role_enum, slug, zid, dhcp=dhcp_enabled, gw_ip_id=gw_ip_id, removed=prefix_removed
                )
            )
            out.append(_gateway_row_sql(gw_id, gw_ip_id, prefix_id))
            out.append(_gateway_heal_sql(gw_ip_id, gw_addr, gw_id, prefix_id, zid, dhcp=dhcp_enabled))
            if dhcp_enabled:
                pool_id = str(uuid.uuid5(LOCAL_NS, f"dhcp-pool:{zid}"))
                pool_start_offset, pool_end_offset = _dhcp_pool_offsets(net, node_count)
                pool_start = str(net.network_address + pool_start_offset)
                pool_end = str(net.network_address + pool_end_offset)
                out.append(_pool_sql(pool_id, prefix_id, pool_start, pool_end, zid))
        else:
            out.append(_prefix_sql(prefix_id, cidr, role_enum, slug, zid, removed=prefix_removed))
            if slug == "management":
                fixture_ip_id = str(uuid.uuid5(LOCAL_NS, f"gateway-fixture-ip:{zid}"))
                fixture_id = str(uuid.uuid5(LOCAL_NS, f"gateway-fixture:{zid}"))
                # .1 is the reserved gateway hole; 45-zone puts bridge BMC hosts at .2-.9.
                out.append(_gateway_ip_sql(fixture_ip_id, gw_addr, net.prefixlen, zid))
                out.append(_gateway_row_sql(fixture_id, fixture_ip_id, prefix_id))
    out.append("COMMIT;\n")
    return "".join(out)


if __name__ == "__main__":
    logs_to_stderr()
    print(generate(), end="")
