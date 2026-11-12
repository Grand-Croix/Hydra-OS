"""Storage-layouts JSON shape. Pure — same value goes to Bridge Redis
(``custom_fields.storage_layouts``) AND Hub Postgres (``Device.storageLayouts``)."""

from __future__ import annotations

from collections.abc import Sequence

from local.derived import extra_disk_serial, extra_disk_wwn, node_serial, node_wwn
from local.render import scsi_suffix
from local.schema import DiskSpec

GIB = 1024 * 1024 * 1024


def sim_drives(ipmi_mac: str, disk_gb: int, disks: Sequence[DiskSpec] = ()) -> list[dict]:
    """Every disk the node's VM gets: the OS disk ``sda`` plus each extra ``disks`` entry.

    Names, serials and WWNs follow ``render.render_domain`` (ssd/hdd → ``sdb``…, nvme →
    ``nvme0n1``…), so the seeded ``StorageDrive`` rows equal what discovery's ``lsblk`` reports.
    NVMe disks have no WWN: render hands qemu only their serial.
    """
    drives = [
        {
            "name": "sda",
            "type": "ssd",
            "serial": node_serial(ipmi_mac),
            "wwn": node_wwn(ipmi_mac),
            "size_bytes": disk_gb * GIB,
        }
    ]
    scsi = nvme = 0
    for i, d in enumerate(disks):
        if d.type == "nvme":
            name, wwn = f"nvme{nvme}n1", None
            nvme += 1
        else:
            name, wwn = f"sd{scsi_suffix(scsi)}", extra_disk_wwn(ipmi_mac, i)
            scsi += 1
        drives.append(
            {
                "name": name,
                "type": d.type,
                "serial": extra_disk_serial(ipmi_mac, i),
                "wwn": wwn,
                "size_bytes": d.size_gb * GIB,
            }
        )
    return drives


def _capabilities(num_disks: int) -> list[str]:
    """Mirror of ``buildCapabilitiesList`` (its ``modelUniform`` branch: sim disks in a group are
    identical) in ``apps/api/src/brokkr-bridge/discovery/composers/storage-layouts.composer.ts``."""
    caps = ["direct", "lvm"]
    if num_disks >= 2:
        caps.append("raid0")
        if num_disks % 2 == 0:
            caps.append("raid1")
    if num_disks >= 3:
        caps.append("raid5")
    if num_disks >= 4:
        caps.append("raid6")
        if num_disks % 2 == 0:
            caps.append("raid10")
    if num_disks >= 6:
        caps.append("raid50")
    if num_disks >= 8:
        caps.append("raid60")
    return sorted(caps)


def _assignment(group: str, mountpoint: str) -> dict:
    return {"group": group, "config": "lvm", "file_system": "ext4", "mountpoint": mountpoint}


def build_storage_layouts(ipmi_mac: str, disk_gb: int, disks: Sequence[DiskSpec] = ()) -> dict:
    """Single source of truth for the disk shape bridge consumes.

    Bridge correlates ``lsblk -o NAME,SERIAL,WWN`` against ``configs[].disks[]``
    by serial/WWN, so values MUST match qemu's SCSI INQUIRY (same ``ipmi_mac``).
    One group per (type, size). Every group gets a default assignment, as discovery's composer
    gives it: the OS disk's group is ``/``, the rest ``/data<n>``, and HDD groups also ``/cold<n>``;
    the hub's suggested ``diskLayouts`` sends an empty mountpoint for any group left unassigned.
    """
    groups: dict[str, dict] = {}
    for drive in sim_drives(ipmi_mac, disk_gb, disks):
        size_gb = drive["size_bytes"] // GIB
        group = groups.setdefault(
            f"SIM_{drive['type'].upper()}_{size_gb}GB",
            {"disk_type": drive["type"], "disks": [], "size_per_disk": drive["size_bytes"]},
        )
        group["disks"].append({"name": drive["name"], "serial": drive["serial"], "wwn": drive["wwn"]})
    os_group, *other_groups = groups
    data_groups = [_assignment(name, f"/data{i}") for i, name in enumerate(other_groups)]
    hdd_groups = [name for name in other_groups if groups[name]["disk_type"] == "hdd"]
    cold_groups = [_assignment(name, f"/cold{i}") for i, name in enumerate(hdd_groups)]
    return {
        "configs": [
            {
                "disk_group_name": name,
                "disk_type": g["disk_type"],
                "disks": g["disks"],
                "num_disks": len(g["disks"]),
                "size_per_disk": g["size_per_disk"],
                "capabilities": _capabilities(len(g["disks"])),
                "file_systems": ["ext4", "xfs"],
            }
            for name, g in groups.items()
        ],
        "default": {
            "os_disks_group": _assignment(os_group, "/"),
            "data_disks_groups": data_groups,
            "cold_storage_disks_groups": cold_groups,
        },
    }
