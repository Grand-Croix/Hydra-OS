from __future__ import annotations

import re
from pathlib import Path

import pytest
from local.schema import BMC_CRED_RE, CAPS, MAC_RE, NAME_MAX_LEN, NAME_RE

_ROOT = Path(__file__).resolve().parents[3]
RULES = _ROOT / "packages" / "local-lab-contract" / "src" / "schemas" / "fleet-rules.ts"


def _ts_source() -> str:
    return RULES.read_text()


def _ts_regex(name: str) -> tuple[str, str]:
    m = re.search(rf"^export const {name} = /(.+)/([a-z]*);$", _ts_source(), re.M)
    assert m, f"{name} not found in {RULES}"
    return m.group(1), m.group(2)


def _ts_int(name: str) -> int:
    m = re.search(rf"^export const {name} = (\d+);$", _ts_source(), re.M)
    assert m, f"{name} not found in {RULES}"
    return int(m.group(1))


def _ts_caps() -> dict[str, int]:
    m = re.search(r"^export const CAPS = \{(.*)\} as const;$", _ts_source(), re.M)
    assert m, f"CAPS not found in {RULES}"
    return {key: int(value) for key, value in re.findall(r"(\w+): (\d+)", m.group(1))}


def _as_js(pattern: str) -> str:
    return re.sub(r"\\Z$", "$", pattern)


@pytest.mark.parametrize(
    ("name", "compiled"),
    [("NAME_RE", NAME_RE), ("MAC_RE", MAC_RE), ("BMC_CRED_RE", BMC_CRED_RE)],
)
def test_regex_matches_the_contract_reading_z_as_an_unflagged_dollar(name: str, compiled: re.Pattern[str]):
    assert _ts_regex(name) == (_as_js(compiled.pattern), "")


def test_name_max_len_matches_the_contract():
    assert _ts_int("NAME_MAX_LEN") == NAME_MAX_LEN


def test_caps_match_the_contract():
    assert _ts_caps() == CAPS
