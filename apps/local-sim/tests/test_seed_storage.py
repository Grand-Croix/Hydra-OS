"""The seeded drive list and storage layout cover every disk the VM gets, under the names and
serials render gives it, so a re-seed never shrinks a multi-disk server back to ``sda``."""

from __future__ import annotations

import re
from pathlib import Path

import pytest
from local.derived import node_serial, node_wwn
from local.render import render_domain
from local.schema import DiskSpec, Fleet
from local.seed.storage import GIB, _capabilities, build_storage_layouts, sim_drives

MAC = "52:54:00:bc:00:01"
TEMPLATES_DIR = Path(__file__).parent.parent / "templates"
MULTIDISK = [
    *(DiskSpec(size_gb=10, type="ssd") for _ in range(4)),
    DiskSpec(size_gb=10, type="nvme"),
    *(DiskSpec(size_gb=10, type="ssd") for _ in range(4)),
    *(DiskSpec(size_gb=10, type="hdd") for _ in range(2)),
    DiskSpec(size_gb=10, type="nvme"),
]


def _rendered_serials(disks: list[DiskSpec]) -> dict[str, str]:
    fleet = Fleet.model_validate(
        {
            "network": {"name": "n", "cidr": "192.168.200.0/24", "domain": "d", "bmc_cidr": "192.168.105.0/24"},
            "nodes": [
                {
                    "name": "cpu-1",
                    "ipmi_mac": MAC,
                    "data_mac": "52:54:00:da:00:01",
                    "disks": [d.model_dump() for d in disks],
                }
            ],
        }
    )
    xml = render_domain(
        fleet,
        fleet.nodes[0],
        TEMPLATES_DIR,
        overlay_path="/tmp/o.img",
        console_log_path="/tmp/c.log",
        console_tcp_port=9300,
        vmnet_socket_path="/tmp/s.sock",
        emulator_path="/bin/qemu",
        host_os_override="linux",
        host_arch_override="amd64",
        accel_override="kvm",
    )
    scsi = dict(re.findall(r"<target dev='(sd[a-z]+)'.*?<serial>([^<]+)</serial>", xml, re.S))
    nvme = {f"nvme{i}n1": s for i, s in enumerate(re.findall(r"nvme,serial=([^,]+),", xml))}
    return scsi | nvme


def test_multi_disk_node_yields_every_disk_with_the_vm_names_and_serials():
    drives = sim_drives(MAC, 40, MULTIDISK)

    assert [d["name"] for d in drives] == [
        "sda",
        *(f"sd{c}" for c in "bcde"),
        "nvme0n1",
        *(f"sd{c}" for c in "fghi"),
        "sdj",
        "sdk",
        "nvme1n1",
    ]
    assert {d["name"]: d["serial"] for d in drives} == _rendered_serials(MULTIDISK)
    assert {d["name"]: d["type"] for d in drives if d["type"] != "ssd"} == {
        "sdj": "hdd",
        "sdk": "hdd",
        "nvme0n1": "nvme",
        "nvme1n1": "nvme",
    }
    assert all(d["wwn"] is None for d in drives if d["type"] == "nvme")
    assert all(d["size_bytes"] == 10 * GIB for d in drives if d["name"] != "sda")


def test_multi_disk_layout_groups_every_disk_and_keeps_sda_as_the_os_target():
    layouts = build_storage_layouts(MAC, 40, MULTIDISK)
    groups = {c["disk_group_name"]: c for c in layouts["configs"]}

    assert {name: g["num_disks"] for name, g in groups.items()} == {
        "SIM_SSD_40GB": 1,
        "SIM_SSD_10GB": 8,
        "SIM_NVME_10GB": 2,
        "SIM_HDD_10GB": 2,
    }
    assert sum(len(g["disks"]) for g in groups.values()) == 13
    assert "raid60" in groups["SIM_SSD_10GB"]["capabilities"]
    default = layouts["default"]
    assert default["os_disks_group"]["group"] == "SIM_SSD_40GB"
    assert [(g["group"], g["mountpoint"]) for g in default["data_disks_groups"]] == [
        ("SIM_SSD_10GB", "/data0"),
        ("SIM_NVME_10GB", "/data1"),
        ("SIM_HDD_10GB", "/data2"),
    ]
    assert [(g["group"], g["mountpoint"]) for g in default["cold_storage_disks_groups"]] == [("SIM_HDD_10GB", "/cold0")]
    assigned = {default["os_disks_group"]["group"], *(g["group"] for g in default["data_disks_groups"])}
    assert assigned == set(groups)


@pytest.mark.parametrize(
    "num_disks,expected",
    [
        (1, ["direct", "lvm"]),
        (2, ["direct", "lvm", "raid0", "raid1"]),
        (3, ["direct", "lvm", "raid0", "raid5"]),
        (4, ["direct", "lvm", "raid0", "raid1", "raid10", "raid5", "raid6"]),
        (5, ["direct", "lvm", "raid0", "raid5", "raid6"]),
        (6, ["direct", "lvm", "raid0", "raid1", "raid10", "raid5", "raid50", "raid6"]),
        (8, ["direct", "lvm", "raid0", "raid1", "raid10", "raid5", "raid50", "raid6", "raid60"]),
    ],
)
def test_capabilities_match_the_hub_composer_for_uniform_groups(num_disks, expected):
    assert _capabilities(num_disks) == expected


def test_single_disk_node_yields_sda_only():
    assert sim_drives(MAC, 40) == [
        {"name": "sda", "type": "ssd", "serial": node_serial(MAC), "wwn": node_wwn(MAC), "size_bytes": 40 * GIB}
    ]
    layouts = build_storage_layouts(MAC, 40)
    assert layouts["configs"] == [
        {
            "disk_group_name": "SIM_SSD_40GB",
            "disk_type": "ssd",
            "disks": [{"name": "sda", "serial": node_serial(MAC), "wwn": node_wwn(MAC)}],
            "num_disks": 1,
            "size_per_disk": 40 * GIB,
            "capabilities": ["direct", "lvm"],
            "file_systems": ["ext4", "xfs"],
        }
    ]
    assert layouts["default"]["data_disks_groups"] == []
    assert layouts["default"]["cold_storage_disks_groups"] == []
