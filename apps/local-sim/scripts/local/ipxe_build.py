"""Build the iPXE EFI binaries + ISO the bridge serves via TFTP.

Rebuilds bridge-api's Dockerfile iPXE stages via one ``docker buildx --target
ipxe-export`` into ``/opt/brokkr/ipxe-builds/``; idempotent on input mtime.
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import tempfile
import time
from pathlib import Path

from local.config import get_settings
from local.logger import log
from local.process_utils import ensure_docker_buildx, ensure_docker_running, run

_OUTPUTS_PER_ARCH = ("ipxe.efi", "snp.efi", "snponly.efi")
_IPXE_BUILDS_DIR = Path(os.environ.get("LOCAL_IPXE_BUILDS_DIR", "/opt/brokkr/ipxe-builds"))
_STAMP_NAME = ".chain-stamp.json"
_DEFAULT_CHAIN_BASE_URL = "http://brokkr.lan:8080"

_EXPORT_TARGET = "ipxe-export"


class IpxeBuildError(RuntimeError):
    pass


def _stamp_file(root: Path) -> Path:
    return root / _STAMP_NAME


# the bridge reads only the fixed paths under _IPXE_BUILDS_DIR, so a bake staged beside them serves nothing
def _staged_dir() -> Path:
    return _IPXE_BUILDS_DIR / ".staged"


def _previous_dir() -> Path:
    return _IPXE_BUILDS_DIR / ".previous"


def _output_rel_paths() -> list[Path]:
    rels = [Path(arch) / name for arch in ("amd64", "arm64") for name in _OUTPUTS_PER_ARCH]
    rels.append(Path("ipxe.iso"))
    return rels


def _stamped_chain_url(root: Path | None = None) -> str | None:
    try:
        data = json.loads(_stamp_file(root or _IPXE_BUILDS_DIR).read_text())
    except (OSError, ValueError):
        return None
    url = data.get("chain_base_url")
    return url if isinstance(url, str) else None


def _newest_input_mtime(spoke_repo: Path) -> float:
    ipxe_dir = spoke_repo / "apps" / "bridge" / "boot" / "ipxe"
    dockerfile = spoke_repo / "apps" / "bridge" / "Dockerfile"
    mtimes = [dockerfile.stat().st_mtime] if dockerfile.exists() else []
    if ipxe_dir.is_dir():
        for p in ipxe_dir.rglob("*"):
            if p.is_file():
                mtimes.append(p.stat().st_mtime)
    return max(mtimes) if mtimes else 0.0


def _oldest_output_mtime(root: Path) -> float:
    paths = [root / rel for rel in _output_rel_paths()]
    if not all(p.exists() for p in paths):
        return 0.0
    return min(p.stat().st_mtime for p in paths)


def build_ipxe_binaries(force: bool = False, chain_base_url: str | None = None, stage: bool = False) -> bool:
    """Build iPXE EFI binaries + ISO into ``/opt/brokkr/ipxe-builds/``; True if a build ran.

    ``chain_base_url`` is baked in via ``--build-arg CHAIN_BASE_URL``; a changed URL forces a rebuild.
    ``stage`` writes the set and its stamp under ``.staged/`` for ``promote_staged`` instead.
    """
    spoke_repo = get_settings().bridge.api_repo
    bridge_dir = spoke_repo / "apps" / "bridge"
    if not (bridge_dir / "boot" / "ipxe").is_dir():
        raise IpxeBuildError(f"apps/bridge/boot/ipxe not found at {spoke_repo}. Set HUB_REPO_PATH.")
    if not (bridge_dir / "Dockerfile").is_file():
        raise IpxeBuildError(f"apps/bridge/Dockerfile not found at {spoke_repo}. Set HUB_REPO_PATH.")

    effective_url = chain_base_url if chain_base_url is not None else _DEFAULT_CHAIN_BASE_URL
    root = _staged_dir() if stage else _IPXE_BUILDS_DIR
    fresh = _oldest_output_mtime(root) >= _newest_input_mtime(spoke_repo)
    stamp_matches = _stamped_chain_url(root) == effective_url
    if not force and fresh and stamp_matches:
        log.skip(f"iPXE binaries up-to-date in {root} (CHAIN_BASE_URL={effective_url})")
        return False

    # Always pass the sim's URL explicitly — the Dockerfile default targets the hosted nginx :443, so the
    # sim must not fall back to it (it has no TLS terminator; its endpoint is plaintext http).
    build_args = ["--build-arg", f"CHAIN_BASE_URL={effective_url}"]

    ensure_docker_running()
    ensure_docker_buildx()
    for arch in ("amd64", "arm64"):
        (root / arch).mkdir(parents=True, exist_ok=True)

    log.info(f"build iPXE artifacts (docker buildx → {_EXPORT_TARGET})")
    with tempfile.TemporaryDirectory(prefix="ipxe-export-") as tmp:
        run(
            "docker",
            "buildx",
            "build",
            "-f",
            str(bridge_dir / "Dockerfile"),
            "--target",
            _EXPORT_TARGET,
            *build_args,
            "-o",
            f"type=local,dest={tmp}",
            str(spoke_repo),
        )
        export_root = Path(tmp) / "export"
        for arch in ("amd64", "arm64"):
            export_dir = export_root / arch
            if not export_dir.is_dir():
                raise IpxeBuildError(f"{_EXPORT_TARGET} did not produce /export/{arch}/ in output")
            for name in _OUTPUTS_PER_ARCH:
                src = export_dir / name
                if not src.is_file():
                    raise IpxeBuildError(f"{_EXPORT_TARGET} missing {name} in /export/{arch}/")
                shutil.copy2(src, root / arch / name)
        iso_src = export_root / "ipxe.iso"
        if not iso_src.is_file():
            raise IpxeBuildError(f"{_EXPORT_TARGET} did not produce /export/ipxe.iso")
        shutil.copy2(iso_src, root / "ipxe.iso")

    _stamp_file(root).write_text(json.dumps({"chain_base_url": effective_url, "built_at": time.time()}))
    log.success(f"iPXE binaries → {root} (CHAIN_BASE_URL={effective_url})")
    return True


def _swap_in(src_root: Path, keep_root: Path | None) -> None:
    """Replace the live set with ``src_root``'s; the live stamp leaves first and the new one lands last,
    so the live dir never pairs a stamp with binaries it does not describe."""
    live_stamp = _stamp_file(_IPXE_BUILDS_DIR)
    if keep_root is not None:
        shutil.rmtree(keep_root, ignore_errors=True)
        keep_root.mkdir(parents=True)
    if live_stamp.exists():
        if keep_root is not None:
            os.replace(live_stamp, _stamp_file(keep_root))
        else:
            live_stamp.unlink()
    for rel in _output_rel_paths():
        live = _IPXE_BUILDS_DIR / rel
        if keep_root is not None and live.exists():
            (keep_root / rel).parent.mkdir(parents=True, exist_ok=True)
            os.replace(live, keep_root / rel)
        src = src_root / rel
        if src.exists():
            live.parent.mkdir(parents=True, exist_ok=True)
            os.replace(src, live)
    os.replace(_stamp_file(src_root), live_stamp)
    shutil.rmtree(src_root, ignore_errors=True)


def promote_staged() -> bool:
    """Swap the staged set in and keep the replaced one under ``.previous/``; False when nothing is staged."""
    staged = _staged_dir()
    url = _stamped_chain_url(staged)
    if url is None:
        log.warn(f"no staged iPXE bake in {staged} — nothing to promote")
        return False
    _swap_in(staged, _previous_dir())
    log.success(f"promoted the staged iPXE bake → {_IPXE_BUILDS_DIR} (CHAIN_BASE_URL={url})")
    return True


def restore_previous() -> bool:
    """Swap the set ``promote_staged`` replaced back in; False when no previous set is kept."""
    previous = _previous_dir()
    url = _stamped_chain_url(previous)
    if url is None:
        log.warn(f"no previous iPXE bake in {previous} — nothing to restore")
        return False
    _swap_in(previous, None)
    log.success(f"restored the previous iPXE bake → {_IPXE_BUILDS_DIR} (CHAIN_BASE_URL={url})")
    return True


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Build the iPXE EFI binaries + ISO the bridge serves via TFTP.")
    parser.add_argument(
        "--chain-base-url",
        default=None,
        help=f"IP-literal CHAIN_BASE_URL baked into the binaries (default: {_DEFAULT_CHAIN_BASE_URL}).",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Rebuild even when artifacts are up-to-date and the stamp matches.",
    )
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--stage", action="store_true", help="Build into .staged/ and leave the live set untouched.")
    mode.add_argument(
        "--promote", action="store_true", help="Swap the staged set in, keeping the old one in .previous/."
    )
    mode.add_argument("--restore", action="store_true", help="Swap the set the last --promote replaced back in.")
    args = parser.parse_args(argv)
    if args.promote:
        raise SystemExit(0 if promote_staged() else 1)
    if args.restore:
        raise SystemExit(0 if restore_previous() else 1)
    build_ipxe_binaries(force=args.force, chain_base_url=args.chain_base_url, stage=args.stage)


if __name__ == "__main__":
    main()
