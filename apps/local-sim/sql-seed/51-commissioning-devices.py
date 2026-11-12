#!/usr/bin/env python
"""Generator: seed=commissioning nodes → role=NULL commissioning devices (IPMI address; eth0 carries the
node's static data-plane address unless ``network.dhcp`` leaves it MAC-only)."""

from __future__ import annotations

import ipaddress

from local.config import get_settings
from local.derived import effective_bmc_ip, effective_node_ip, sim_device_uuid
from local.schema import require_fleet
from local.seed.interfaces import (
    IPMI_NIC,
    emit_data_nic,
    emit_data_nic_ip_delete,
    emit_device_name_clear,
    emit_device_zone_move_prep,
    emit_interface,
    emit_ip_on_data_nic,
    emit_ip_on_interface,
    emit_role_trigger,
)
from local.sqlemit import header, logs_to_stderr, q
from local.zones import zone_uuid


def generate() -> str:
    s = get_settings()
    host_arch = s.sim.host_arch
    sol_port = "ttyAMA0" if host_arch == "arm64" else "ttyS0"

    fleet = require_fleet()
    network = fleet.network
    bmc_cidr = network.bmc_cidr
    data_prefixlen = ipaddress.ip_network(network.cidr, strict=False).prefixlen
    mode = "dhcp" if network.dhcp else "static"

    # Bracket the write-once trigger only when this generator has a device to write: an empty run
    # would take ACCESS EXCLUSIVE on Device for nothing.
    has_commissioning = any(n.seed == "commissioning" for n in fleet.nodes)

    out: list[str] = [header("51-commissioning-devices.py"), "BEGIN;\n"]
    if has_commissioning:
        out.append(emit_role_trigger(on=False))

    for i, n in enumerate(fleet.nodes):
        if n.seed != "commissioning":
            continue
        device_id = sim_device_uuid(i)
        zone_id = zone_uuid(fleet.zone_for(n.zone).index)
        org = f'(SELECT "organizationId" FROM "Zone" WHERE id = {q(zone_id)})'
        name = n.name
        ipmi = effective_bmc_ip(n, bmc_cidr, i)
        primary = f"{effective_node_ip(n, network.cidr, i)}/{data_prefixlen}"

        out.append(
            f"-- {name} id={device_id} (role=null commissioning, {mode}) ipmi={ipmi}"
            + ("" if network.dhcp else f" eth0={primary}")
        )
        out.append(emit_device_name_clear(device_id, zone_id, name, org))
        out.append(emit_device_zone_move_prep(device_id, zone_id))
        out.append(
            f"""INSERT INTO "Device" (
    id, name, status, role,
    "zoneId", "networkType",
    "supplierId",
    architecture, "netplanOverride", "updatedAt"
) VALUES (
    {q(device_id)}, {q(name)}, 'PLANNED'::"DeviceStatus", NULL,
    {q(zone_id)}, 'Public'::"DeviceNetworkType",
    {org},
    {q(host_arch)}, NULL, NOW()
)
ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name, status = EXCLUDED.status, role = EXCLUDED.role,
    "zoneId" = EXCLUDED."zoneId", "networkType" = EXCLUDED."networkType",
    "supplierId" = EXCLUDED."supplierId",
    architecture = EXCLUDED.architecture, "netplanOverride" = NULL,
    "deletedAt" = NULL, "updatedAt" = NOW();"""
        )
        # Deployment.serverId is RESTRICT, so the history 61 seeds on this device goes before its Server row
        server_ids = f'SELECT id FROM "Server" WHERE "deviceId" = {q(device_id)}'
        deployment_ids = f'SELECT id FROM "Deployment" WHERE "serverId" IN ({server_ids})'
        out.append(f'DELETE FROM "DeviceDiagnostics" WHERE "deploymentId" IN ({deployment_ids});')
        out.append(f'DELETE FROM "Deployment" WHERE "serverId" IN ({server_ids});')
        out.append(f'DELETE FROM "StorageDrive" WHERE "deviceId" = {q(device_id)};')
        out.append(f'DELETE FROM "Server" WHERE "deviceId" = {q(device_id)};')
        out.append(
            f"""INSERT INTO "DeviceSolConfig" (
    "deviceId", "solCapable", "solEnabled", "baudRate", "optimalPort", "availablePorts", "updatedAt"
) VALUES (
    {q(device_id)}, true, true, 115200, {q(sol_port)}, ARRAY[{q(sol_port)}]::text[], NOW()
)
ON CONFLICT ("deviceId") DO UPDATE SET
    "solCapable" = EXCLUDED."solCapable", "solEnabled" = EXCLUDED."solEnabled",
    "baudRate" = EXCLUDED."baudRate", "optimalPort" = EXCLUDED."optimalPort",
    "availablePorts" = EXCLUDED."availablePorts", "updatedAt" = NOW();"""
        )
        out.extend(emit_data_nic(device_id, n.data_mac))
        if network.dhcp:
            # production shape: eth0 stays MAC-only until the device is claimed, so the hub renders
            # the wildcard DHCP netplan and the bridge leases the live image its address
            out.append(emit_data_nic_ip_delete(device_id, n.data_mac))
        else:
            # nothing serves DHCP on a static fleet, so eth0 carries the address the sim bakes into
            # this node's iPXE and the hub's planner renders a static netplan for the live image
            out.extend(emit_ip_on_data_nic(device_id, n.data_mac, primary, org))
        out.append(emit_interface(device_id, IPMI_NIC, n.ipmi_mac))
        out.extend(emit_ip_on_interface(device_id, IPMI_NIC, ipmi, org))
        out.append("")

    if has_commissioning:
        out.append(emit_role_trigger(on=True))
    out.append("COMMIT;")
    return "\n".join(out) + "\n"


if __name__ == "__main__":
    logs_to_stderr()
    print(generate(), end="")
