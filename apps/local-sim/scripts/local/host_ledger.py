"""This slot's record of the privileged host state it added: loopback /32 aliases, BMC reject routes and the
Linux data-plane NAT rules, each written before its privileged add.

Kept apart from fleet-applied.json, which means the applied topology, is cleared by nuke and is written only
on success; a bring-up that fails after its adds, or a network generation the manifest never recorded, would
otherwise leave state that no teardown knows to remove. An entry leaves only when its delete succeeds or the
host no longer carries it."""

from __future__ import annotations

import json
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Literal

from pydantic import TypeAdapter, ValidationError

from local.applied import atomic_write_text
from local.config import StateSettings, get_settings


@dataclass(frozen=True)
class LedgerEntry:
    kind: Literal["lo-alias", "bmc-route", "bridge-nat"]
    value: str
    bridge: str | None = None


_ENTRIES = TypeAdapter(list[LedgerEntry])


def ledger_path(state: StateSettings | None = None) -> Path:
    return (state or get_settings().state).run_dir / "host-state.json"


def read(path: Path | None = None) -> list[LedgerEntry]:
    """The ledgered entries, or none when the ledger is missing or unparseable."""
    try:
        return _ENTRIES.validate_python(json.loads((path or ledger_path()).read_text()))
    except (OSError, ValueError, ValidationError):
        return []


def _write(entries: list[LedgerEntry]) -> None:
    path = ledger_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    atomic_write_text(path, json.dumps([asdict(e) for e in entries]))


def record(entry: LedgerEntry) -> None:
    entries = read()
    if entry not in entries:
        _write([*entries, entry])


def forget(entry: LedgerEntry) -> None:
    entries = read()
    if entry in entries:
        _write([e for e in entries if e != entry])
