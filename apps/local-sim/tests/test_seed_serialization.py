from __future__ import annotations

import os
import re
import shutil
import subprocess
from pathlib import Path

import pytest

_SIM_ROOT = Path(__file__).resolve().parents[1]
_REPO_ROOT = _SIM_ROOT.parents[1]
_NOTIFY_SQL = _SIM_ROOT / "sql-seed" / "20-lifecycle-change-notify.sql"
_FLEET_NIX = _REPO_ROOT / "devenv" / "modules" / "fleet.nix"
_SPOKE_NIX = _REPO_ROOT / "devenv" / "modules" / "spoke.nix"
_DEVENV_README = _REPO_ROOT / "devenv" / "README.md"
_ARCHITECTURE_MD = _REPO_ROOT / "docs" / "architecture.md"
_SIM_CLAUDE_MD = _SIM_ROOT / "CLAUDE.md"
_LOCK = "pg_advisory_lock(728310042)"
_SEP = "\x1f"


@pytest.fixture
def sim_copy(tmp_path) -> Path:
    root = tmp_path / "sim"
    shutil.copytree(_SIM_ROOT / "scripts" / "tasks", root / "scripts" / "tasks")
    seed = root / "sql-seed"
    seed.mkdir()
    for src in (_SIM_ROOT / "sql-seed").iterdir():
        if src.suffix in (".py", ".sql"):
            shutil.copy(src, seed / src.name)
    return root


def _stub(bin_dir: Path, name: str, body: str) -> None:
    bin_dir.mkdir(exist_ok=True)
    path = bin_dir / name
    path.write_text(f"#!/bin/sh\n{body}\n")
    path.chmod(0o755)


def _run(script: Path, bin_dir: Path, **env: str) -> subprocess.CompletedProcess[str]:
    full = {**os.environ, "PATH": f"{bin_dir}:{os.environ['PATH']}", **env}
    return subprocess.run(
        ["bash", str(script)],
        env=full,
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )


def _logged_calls(log: Path) -> list[list[str]]:
    return [line.split(_SEP)[:-1] for line in log.read_text().splitlines()]


def test_every_seed_applier_takes_the_notify_advisory_lock(sim_copy, tmp_path):
    bin_dir = tmp_path / "bin"
    log = tmp_path / "psql.log"
    _stub(bin_dir, "psql", f"for a in \"$@\"; do printf '%s{_SEP}' \"$a\" >> '{log}'; done; echo >> '{log}'; echo 1")
    _stub(bin_dir, "python", "[ \"$1\" = -m ] && exit 3; echo 'SELECT 1;'")
    dsn = "postgresql://stub@127.0.0.1:1/stub"
    scripts = sim_copy / "scripts" / "tasks"

    for script in ("stack-sql-seed.sh", "sql-seed-run.sh"):
        res = _run(scripts / script, bin_dir, HUB_DATABASE_URL=dsn)
        assert res.returncode == 0, res.stderr

    applies = [call for call in _logged_calls(log) if "-f" in call]
    static = len(list((sim_copy / "sql-seed").glob("*.sql")))
    generators = len(list((sim_copy / "sql-seed").glob("[0-9]*.py")))
    assert len(applies) == static + generators
    for call in applies:
        f_at = call.index("-f")
        locks = [i for i, arg in enumerate(call[:-1]) if arg == "-c" and _LOCK in call[i + 1]]
        assert locks and locks[0] < f_at, call


def test_notify_triggers_are_created_only_when_missing():
    text = _NOTIFY_SQL.read_text()
    assert "DROP TRIGGER" not in text
    assert "pg_advisory" not in text
    guard = "IF NOT EXISTS (SELECT 1 FROM pg_trigger"
    creates = [m.start() for m in re.finditer(r"CREATE TRIGGER", text)]
    assert len(creates) == 2
    for pos in creates:
        before = text[:pos]
        opened = before.rfind(guard)
        assert opened != -1
        assert "END IF" not in before[opened:]


def test_deployment_notify_payload_keys_layer_slugs_by_layer_role():
    text = _NOTIFY_SQL.read_text()
    assert '\'baseLayer\', (SELECT slug FROM "Layer" WHERE id = NEW."baseLayerId")' in text
    assert '\'rescueLayer\', (SELECT slug FROM "Layer" WHERE id = NEW."rescueLayerId")' in text
    assert "'selectedOs'" not in text
    assert "'rescueOs'" not in text


def _nix_block(text: str, opener: str) -> str:
    start = text.index(opener)
    depth = 0
    for i in range(start + len(opener) - 1, len(text)):
        if text[i] == "{":
            depth += 1
        elif text[i] == "}":
            depth -= 1
            if depth == 0:
                return text[start : i + 1]
    raise AssertionError(f"unbalanced block {opener}")


def test_sim_seed_runs_after_sql_seed_notify():
    block = _nix_block(_FLEET_NIX.read_text(), '"sim:seed" = {')
    after = re.search(r"after = \[(.*?)\];", block, re.S)
    assert after is not None
    assert '"sql-seed:notify"' in after.group(1)
    exec_at = block.index("exec = ''")
    run_at = block.index("sql-seed-run.sh")
    assert "fleetEndpointEnv" in block[exec_at:run_at]


def _bridge_after(text: str) -> str:
    for match in re.finditer(r"after = \[(.*?);", text, re.S):
        if '"spoke:init"' in match.group(1) and '"devenv:processes:redis"' in match.group(1):
            return match.group(1)
    raise AssertionError("no bridge process after list in spoke.nix")


def test_the_spoke_waits_for_the_seed_with_zone_crypto_dormant_and_redis_acls_off():
    after = _bridge_after(_SPOKE_NIX.read_text())
    knob_free = [part for part in after.split("++") if "hubKeyed" not in part and "aclEnabled" not in part]
    assert any('"sim:seed"' in part for part in knob_free), after


def test_every_documented_bring_up_dag_runs_the_seed_before_the_spoke():
    readme = next(line for line in _DEVENV_README.read_text().splitlines() if "fleet:init → fleet" in line)
    assert readme.index("sim:seed") < readme.index("spoke"), readme

    module = next(line for line in _FLEET_NIX.read_text().splitlines() if line.startswith("# DAG:"))
    assert module.index("sim:seed") < module.index("spoke"), module

    mermaid = _ARCHITECTURE_MD.read_text()
    assert mermaid.index('seed["sim:seed"]') < mermaid.index("sp[spoke]"), "docs/architecture.md"

    steps = _SIM_CLAUDE_MD.read_text().splitlines()
    seed_step = next(i for i, line in enumerate(steps) if re.match(r"\d+\. \*\*`sim:seed`\*\*", line))
    spoke_step = next(i for i, line in enumerate(steps) if re.match(r"\d+\. \*\*spoke\*\*", line))
    assert seed_step < spoke_step, "apps/local-sim/CLAUDE.md"


def test_org_wait_timeout_names_the_configured_hub(sim_copy, tmp_path):
    bin_dir = tmp_path / "bin"
    _stub(bin_dir, "psql", "exit 2")
    _stub(bin_dir, "sleep", "exit 0")
    res = _run(
        sim_copy / "scripts" / "tasks" / "sql-seed-run.sh",
        bin_dir,
        HUB_DATABASE_URL="postgresql://stub@127.0.0.1:1/stub",
        HUB_ENDPOINT="http://127.0.0.1:20500",
    )
    assert res.returncode == 1
    assert "http://127.0.0.1:20500" in res.stderr
    assert ":3000" not in res.stderr


_MANIFEST_URL = "https://assets.test/os-layers/releases/7/manifest.json"


@pytest.fixture
def layer_seed(sim_copy, tmp_path):
    bin_dir = tmp_path / "bin"
    hub = tmp_path / "hub"
    (hub / "apps" / "api").mkdir(parents=True)
    ready = tmp_path / "build-ready"
    _stub(
        bin_dir,
        "python",
        f"[ \"$*\" = '-m local.manifest_fetch --seed-info' ] && {{ echo '{_MANIFEST_URL} 7 dev'; exit 0; }}\n"
        '[ "$1" = -m ] && exit 9\n'
        "echo 'SELECT 1;'",
    )
    _stub(
        bin_dir,
        "psql",
        f"""sql=$(cat)
case "$sql" in
  *'SELECT status FROM "LayerBuild"'*) [ -f '{ready}' ] && echo READY ;;
  *'UPDATE "PlatformSettings"'*) echo "$*" >> '{tmp_path / "pin.log"}' ;;
  *) echo 1 ;;
esac""",
    )

    def run(*, pnpm_body: str = f"touch '{ready}'", **env: str) -> subprocess.CompletedProcess[str]:
        _stub(bin_dir, "pnpm", f"echo \"$PWD|$DATABASE_URL|$*\" >> '{tmp_path / 'pnpm.log'}'\n{pnpm_body}")
        return _run(
            sim_copy / "scripts" / "tasks" / "sql-seed-run.sh",
            bin_dir,
            **{"HUB_DATABASE_URL": "postgresql://stub@127.0.0.1:1/stub", "HUB_REPO_PATH": str(hub), **env},
        )

    def log(name: str) -> list[str]:
        path = tmp_path / name
        return path.read_text().splitlines() if path.exists() else []

    return run, log, ready, hub


def test_seed_imports_the_manifest_with_the_hub_seeder_and_pins_it_as_default(layer_seed):
    run, log, _, hub = layer_seed
    res = run()
    assert res.returncode == 0, res.stderr
    assert log("pnpm.log") == [
        f"{hub}/apps/api|postgresql://stub@127.0.0.1:1/stub|"
        f"exec tsx src/scripts/layers/seed-from-manifest.ts --seed-script --url={_MANIFEST_URL}"
    ]
    [pin] = log("pin.log")
    assert "ver=7" in pin
    assert "env=dev" in pin


def test_seed_skips_the_import_of_an_already_ready_build_but_still_pins_it(layer_seed):
    run, log, ready, _ = layer_seed
    ready.touch()
    res = run()
    assert res.returncode == 0, res.stderr
    assert log("pnpm.log") == []
    assert len(log("pin.log")) == 1


def test_seed_fails_when_the_import_leaves_the_build_unready(layer_seed):
    run, log, _, _ = layer_seed
    res = run(pnpm_body="exit 1")
    assert res.returncode == 1
    assert "is not READY" in res.stderr
    assert log("pin.log") == []


def test_seed_tolerates_a_concurrent_import_of_the_same_build(layer_seed):
    run, log, ready, _ = layer_seed
    res = run(pnpm_body=f"touch '{ready}'; echo 'Cannot re-import' >&2; exit 1")
    assert res.returncode == 0, res.stderr
    assert len(log("pin.log")) == 1


def test_seed_keeps_the_existing_catalog_when_the_manifest_is_unreachable(sim_copy, tmp_path):
    bin_dir = tmp_path / "bin"
    _stub(bin_dir, "psql", "cat >/dev/null; echo 1")
    _stub(bin_dir, "python", "[ \"$1\" = -m ] && exit 3; echo 'SELECT 1;'")
    pnpm_ran = tmp_path / "pnpm-ran"
    _stub(bin_dir, "pnpm", f"touch '{pnpm_ran}'")
    res = _run(
        sim_copy / "scripts" / "tasks" / "sql-seed-run.sh",
        bin_dir,
        HUB_DATABASE_URL="postgresql://stub@127.0.0.1:1/stub",
    )
    assert res.returncode == 0, res.stderr
    assert "layer catalog NOT imported" in res.stderr
    assert not pnpm_ran.exists()


def test_os_catalog_is_seeded_by_the_hub_script_not_a_sim_generator():
    assert not list((_SIM_ROOT / "sql-seed").glob("*os-catalog*"))
    assert "seed-from-manifest.ts" in (_SIM_ROOT / "scripts" / "tasks" / "sql-seed-run.sh").read_text()


def test_seed_fails_when_resolving_the_manifest_crashes(sim_copy, tmp_path):
    bin_dir = tmp_path / "bin"
    _stub(bin_dir, "psql", "cat >/dev/null; echo 1")
    _stub(bin_dir, "python", "[ \"$1\" = -m ] && exit 1; echo 'SELECT 1;'")
    pnpm_ran = tmp_path / "pnpm-ran"
    _stub(bin_dir, "pnpm", f"touch '{pnpm_ran}'")
    res = _run(
        sim_copy / "scripts" / "tasks" / "sql-seed-run.sh",
        bin_dir,
        HUB_DATABASE_URL="postgresql://stub@127.0.0.1:1/stub",
    )
    assert res.returncode == 1
    assert "resolving the OS-layers manifest failed" in res.stderr
    assert not pnpm_ran.exists()


def test_seed_expands_a_leading_tilde_in_the_hub_repo_path(layer_seed, tmp_path):
    run, log, _, hub = layer_seed
    res = run(HOME=str(tmp_path), HUB_REPO_PATH=f"~/{hub.name}")
    assert res.returncode == 0, res.stderr
    assert log("pnpm.log")[0].startswith(f"{hub}/apps/api|")


def test_seed_names_a_missing_hub_checkout_instead_of_a_failed_import(layer_seed, tmp_path):
    run, log, _, _ = layer_seed
    res = run(HUB_REPO_PATH=str(tmp_path / "nowhere"))
    assert res.returncode == 1
    assert "no hub checkout at" in res.stderr
    assert log("pnpm.log") == []


def test_seed_prunes_the_output_of_a_removed_generator(sim_copy, tmp_path):
    bin_dir = tmp_path / "bin"
    log = tmp_path / "psql.log"
    _stub(bin_dir, "psql", f"cat >/dev/null; echo \"$*\" >> '{log}'; echo 1")
    _stub(bin_dir, "python", "[ \"$1\" = -m ] && exit 3; echo 'SELECT 1;'")
    stale = sim_copy / "sql-seed" / "_generated" / "40-os-catalog.sql"
    stale.parent.mkdir()
    stale.write_text("SELECT 1;")
    res = _run(
        sim_copy / "scripts" / "tasks" / "sql-seed-run.sh",
        bin_dir,
        HUB_DATABASE_URL="postgresql://stub@127.0.0.1:1/stub",
    )
    assert res.returncode == 0, res.stderr
    assert not stale.exists()
    assert "40-os-catalog" not in log.read_text()
