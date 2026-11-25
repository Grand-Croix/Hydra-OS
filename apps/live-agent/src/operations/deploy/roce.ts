import { chmod, mkdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { registerOperation } from '../../dispatch/registry';
import { getErrorMessage } from '../../errors';
import { run } from '../../exec';
import { makeLogger } from '../../logger';
import {
  HYDRA_ACS_DISABLE_SERVICE,
  HYDRA_ROCE_ECMP_SERVICE,
  HYDRA_ROCE_ECMP_SH,
  HYDRA_ROCE_QOS_SERVICE,
  HYDRA_ROCE_QOS_SH,
} from '../../render/roce';
import { assertTargetPathSafe } from './target-path';
const logger = makeLogger('deploy');

const UNIT_REL_PATH = 'usr/lib/systemd/system/nvidia-persistenced.service';
const WANTS_DIR_REL_PATH = 'etc/systemd/system/multi-user.target.wants';
const UNIT_MODE = 0o644;
const SCRIPT_MODE = 0o755;
const TIMEOUT_MS = 30_000;
const NETWORKD_KEEP_FOREIGN_ROUTES = '[Network]\nManageForeignRoutes=no\n';

interface EnabledUnit {
  /** Unit file name under etc/systemd/system. */
  name: string;
  content: string;
  /** Files the unit needs (e.g. its ExecStart script), written before the unit. */
  files: { relPath: string; content: string; mode: number }[];
  /** Appended to the warning when installing fails, so the operator sees the consequence. */
  consequence: string;
}

// The seed user-data's runcmd replaces the RoCE fragment's, so its `systemctl enable` never runs on the
// provisioning boot. These units are installed and enabled here instead.
const ENABLED_UNITS: EnabledUnit[] = [
  {
    name: 'hydra-acs-disable.service',
    content: HYDRA_ACS_DISABLE_SERVICE,
    files: [],
    consequence: 'PCIe ACS stays on and GPUDirect RDMA bandwidth will be degraded',
  },
  {
    name: 'hydra-roce-ecmp.service',
    content: HYDRA_ROCE_ECMP_SERVICE,
    files: [
      { relPath: 'usr/local/sbin/hydra-roce-ecmp.sh', content: HYDRA_ROCE_ECMP_SH, mode: SCRIPT_MODE },
      // systemd-networkd deletes routes it did not create whenever it reconfigures a link, which cloud-init's
      // final stage triggers on the first boot (and `netplan apply` does any time), wiping the ECMP routes.
      {
        relPath: 'etc/systemd/networkd.conf.d/10-hydra-roce-ecmp.conf',
        content: NETWORKD_KEEP_FOREIGN_ROUTES,
        mode: UNIT_MODE,
      },
    ],
    consequence: 'no east-west ECMP routes, so cross-node RDMA/NCCL over the RoCE rails will fail',
  },
  {
    name: 'hydra-roce-qos.service',
    content: HYDRA_ROCE_QOS_SERVICE,
    files: [{ relPath: 'usr/local/sbin/hydra-roce-qos.sh', content: HYDRA_ROCE_QOS_SH, mode: SCRIPT_MODE }],
    consequence: 'no DSCP trust / PFC on the RoCE rails, so RoCE runs lossy',
  },
];

// rm before each write so a symlink already at the path is replaced, not followed out of the target.
async function writeTargetFile(targetPath: string, relPath: string, content: string, mode: number): Promise<void> {
  const path = join(targetPath, relPath);
  await mkdir(dirname(path), { recursive: true });
  await rm(path, { force: true });
  await writeFile(path, content, { mode });
  await chmod(path, mode);
}

// The wants symlink is exactly what `systemctl enable` creates, without needing systemctl in the image.
async function installEnabledUnit(targetPath: string, unit: EnabledUnit): Promise<boolean> {
  try {
    for (const f of unit.files) await writeTargetFile(targetPath, f.relPath, f.content, f.mode);
    const unitRelPath = `etc/systemd/system/${unit.name}`;
    await writeTargetFile(targetPath, unitRelPath, unit.content, UNIT_MODE);

    const linkPath = join(targetPath, WANTS_DIR_REL_PATH, unit.name);
    await mkdir(dirname(linkPath), { recursive: true });
    await rm(linkPath, { force: true });
    await symlink(`/${unitRelPath}`, linkPath);
    return true;
  } catch (error) {
    logger.warn(
      `deploy.applyRoceChrootConfig: ${unit.name} not installed/enabled; ${unit.consequence} (deployment continues)`,
      { err: getErrorMessage(error) },
    );
    return false;
  }
}

async function removePersistenceModeFlag(targetPath: string): Promise<boolean> {
  try {
    await stat(join(targetPath, UNIT_REL_PATH));
  } catch {
    return true;
  }

  const r = await run('chroot', [targetPath, 'sed', '-i', 's/\\s*--no-persistence-mode//g', `/${UNIT_REL_PATH}`], {
    timeout_ms: TIMEOUT_MS,
  });

  if (r.exit_code !== 0) {
    logger.warn('deploy.applyRoceChrootConfig: sed failed (deployment continues)', {
      exit_code: r.exit_code,
      stderr: r.stderr.trim(),
    });
    return false;
  }
  return true;
}

export function registerRoceChrootConfigurer(): void {
  registerOperation('deploy.applyRoceChrootConfig', async (input) => {
    const { target_path } = input;
    assertTargetPathSafe(target_path);

    let unitsOk = true;
    for (const unit of ENABLED_UNITS) unitsOk = (await installEnabledUnit(target_path, unit)) && unitsOk;
    const sedOk = await removePersistenceModeFlag(target_path);
    return { success: unitsOk && sedOk };
  });
}
