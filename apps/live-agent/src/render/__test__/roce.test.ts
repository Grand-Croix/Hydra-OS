import { DOCA_APT_KEYRINGS } from '@repo/zctrl-agent-protocol';
import { describe, expect, it } from 'vitest';

import {
  DOCA_APT_PIN,
  HYDRA_ACS_DISABLE_SERVICE,
  HYDRA_ROCE_ECMP_SERVICE,
  HYDRA_ROCE_ECMP_SH,
  HYDRA_ROCE_QOS_SERVICE,
  HYDRA_ROCE_QOS_SH,
  renderRoceUserDataExtras,
} from '../roce/index';

const ENABLED = { enabled: true, docaRepoUrl: 'https://linux.mellanox.com/public/repo/doca/3.0.0/ubuntu24.04/amd64' };

describe('renderRoceUserDataExtras when disabled', () => {
  it('returns empty arrays so the caller can merge unconditionally', () => {
    const out = renderRoceUserDataExtras({ roce: { enabled: false, docaRepoUrl: '' } });
    expect(out.writeFiles).toEqual([]);
    expect(out.runcmd).toEqual([]);
  });

  it('ignores docaRepoUrl when enabled=false (no leak)', () => {
    const out = renderRoceUserDataExtras({
      roce: { enabled: false, docaRepoUrl: 'https://malicious.example/repo' },
    });
    expect(out.writeFiles).toEqual([]);
    expect(out.runcmd).toEqual([]);
  });
});

describe('renderRoceUserDataExtras when enabled', () => {
  it('emits only the DOCA apt pin as a write_files entry', () => {
    const out = renderRoceUserDataExtras({ roce: ENABLED });
    expect(out.writeFiles).toEqual([
      { path: '/etc/apt/preferences.d/doca-pin', content: DOCA_APT_PIN, permissions: '0644' },
    ]);
  });

  it('leaves the QoS unit and script out of the fragment because deploy.applyRoceChrootConfig installs them', () => {
    const out = renderRoceUserDataExtras({ roce: ENABLED });
    const paths = out.writeFiles.map((f) => f.path);
    expect(paths).not.toContain('/etc/systemd/system/hydra-roce-qos.service');
    expect(paths).not.toContain('/usr/local/sbin/hydra-roce-qos.sh');
    expect(out.writeFiles.map((f) => f.content)).not.toContain(HYDRA_ROCE_QOS_SERVICE);
    expect(out.writeFiles.map((f) => f.content)).not.toContain(HYDRA_ROCE_QOS_SH);
    expect(out.runcmd.join('\n')).not.toMatch(/qos|mlnx_qos|dcb /i);
  });

  it('leaves the ACS unit out of the fragment because deploy.applyRoceChrootConfig installs it', () => {
    const out = renderRoceUserDataExtras({ roce: ENABLED });
    expect(out.writeFiles.map((f) => f.path)).not.toContain('/etc/systemd/system/hydra-acs-disable.service');
    expect(out.writeFiles.map((f) => f.content)).not.toContain(HYDRA_ACS_DISABLE_SERVICE);
  });

  // A second installer of the same files would drift from the chroot step's copy and, when the fragment's
  // write_files survives cloud-init's list replacement, overwrite it on the provisioning boot.
  it('leaves the ECMP unit and script out of the fragment because deploy.applyRoceChrootConfig installs them', () => {
    const out = renderRoceUserDataExtras({ roce: ENABLED });
    const paths = out.writeFiles.map((f) => f.path);
    expect(paths).not.toContain('/etc/systemd/system/hydra-roce-ecmp.service');
    expect(paths).not.toContain('/usr/local/sbin/hydra-roce-ecmp.sh');
    expect(out.writeFiles.map((f) => f.content)).not.toContain(HYDRA_ROCE_ECMP_SERVICE);
    expect(out.writeFiles.map((f) => f.content)).not.toContain(HYDRA_ROCE_ECMP_SH);
  });

  it('emits the 5 expected runcmd entries in order', () => {
    const out = renderRoceUserDataExtras({ roce: ENABLED });
    expect(out.runcmd).toHaveLength(5);
    expect(out.runcmd[0]).toContain('GPG-KEY-Mellanox.pub');
    expect(out.runcmd[0]).toContain('gpg --dearmor');
    expect(out.runcmd[0]).toContain('public_keys/nvidia-doca-debian-gpg-public-key.gpg');
    expect(out.runcmd[2]).toBe('apt-get update -y');
    expect(out.runcmd[3]).toContain('apt-get install -y mft kernel-mft-dkms dkms');
    expect(out.runcmd[4]).toBe(
      'systemctl daemon-reload && systemctl enable --now hydra-acs-disable.service hydra-roce-ecmp.service',
    );
  });

  it('substitutes the bridge-provided docaRepoUrl into the apt sources entry', () => {
    const out = renderRoceUserDataExtras({ roce: ENABLED });
    expect(out.runcmd[1]).toContain(ENABLED.docaRepoUrl);
    expect(out.runcmd[1]).toContain('/etc/apt/sources.list.d/doca.list');
  });

  // Every key the bridge can tag a DOCA version with must verify that repo, or apt rejects it and DOCA never installs.
  it('trusts every DOCA signing keyring in signed-by, and fetches each one it lists', () => {
    const out = renderRoceUserDataExtras({ roce: ENABLED });
    const signedBy = /\[signed-by=([^\]]+)\]/.exec(out.runcmd[1] ?? '')?.[1]?.split(',');
    expect(signedBy).toEqual(Object.values(DOCA_APT_KEYRINGS).map((k) => k.path));
    expect(signedBy).toEqual(['/etc/apt/trusted.gpg.d/GPG-KEY-Mellanox.pub', '/etc/apt/keyrings/nvidia-doca-host.gpg']);
    for (const keyring of signedBy ?? []) {
      expect(out.runcmd[0]).toContain(`-o ${keyring}`);
    }
  });

  // apt reads signed-by keyrings as the unprivileged _apt user; a 0750 directory (curl --create-dirs) hides the key.
  it('creates each keyring directory 0755 before writing the key', () => {
    const out = renderRoceUserDataExtras({ roce: ENABLED });
    expect(out.runcmd[0]).toContain('install -d -m 0755 /etc/apt/keyrings && curl -fsSL -o /etc/apt/keyrings/');
    expect(out.runcmd[0]).toContain('install -d -m 0755 /etc/apt/trusted.gpg.d && curl -fsSL');
    expect(out.runcmd[0]).not.toContain('--create-dirs');
  });

  // A .gpg file in trusted.gpg.d is trusted for every apt source; the NVIDIA key must stay scoped to signed-by.
  it('keeps the NVIDIA DOCA key out of the global trusted.gpg.d store', () => {
    expect(DOCA_APT_KEYRINGS.nvidiaDocaHost.path.startsWith('/etc/apt/trusted.gpg.d/')).toBe(false);
  });

  it('different repo URLs produce different runcmd output (no caching bug)', () => {
    const a = renderRoceUserDataExtras({
      roce: { enabled: true, docaRepoUrl: 'https://example.test/A' },
    });
    const b = renderRoceUserDataExtras({
      roce: { enabled: true, docaRepoUrl: 'https://example.test/B' },
    });
    expect(a.runcmd[1]).toContain('https://example.test/A');
    expect(b.runcmd[1]).toContain('https://example.test/B');
  });
});

describe('bundled RoCE static assets (sanity)', () => {
  it('hydra-roce-qos.service is a boot-time oneshot that runs the bundled script after the network is online', () => {
    expect(HYDRA_ROCE_QOS_SERVICE).toMatch(/^Type=oneshot$/m);
    expect(HYDRA_ROCE_QOS_SERVICE).toMatch(/^RemainAfterExit=yes$/m);
    expect(HYDRA_ROCE_QOS_SERVICE).toMatch(/^After=network-online\.target$/m);
    expect(HYDRA_ROCE_QOS_SERVICE).toMatch(/^Wants=network-online\.target$/m);
    expect(HYDRA_ROCE_QOS_SERVICE).toMatch(/^ExecStart=\/usr\/local\/sbin\/hydra-roce-qos\.sh$/m);
    expect(HYDRA_ROCE_QOS_SERVICE).toMatch(/^WantedBy=multi-user\.target$/m);
  });

  it('hydra-roce-qos configures DSCP 26 -> priority 3 and PFC on priority 3 with dcb, not DOCA/MFT tools', () => {
    expect(HYDRA_ROCE_QOS_SH).toMatch(/^#!\/bin\/bash/);
    expect(HYDRA_ROCE_QOS_SH).toContain('dcb app replace dev');
    expect(HYDRA_ROCE_QOS_SH).toContain('dcb pfc set dev');
    expect(HYDRA_ROCE_QOS_SH).toContain('PFC="0:off 1:off 2:off 3:on 4:off 5:off 6:off 7:off"');
    for (const asset of [HYDRA_ROCE_QOS_SERVICE, HYDRA_ROCE_QOS_SH]) {
      expect(asset).not.toMatch(/\bmst\b|mlnx_qos|cable_len|skipping/);
    }
  });

  it('hydra-acs-disable.service contains the setpci PCIe ACS sequence', () => {
    expect(HYDRA_ACS_DISABLE_SERVICE).toContain('setpci');
    expect(HYDRA_ACS_DISABLE_SERVICE).toContain('ECAP_ACS');
  });

  it('hydra-roce-ecmp.sh is a bash script and references the ECMP rails', () => {
    expect(HYDRA_ROCE_ECMP_SH).toMatch(/^#!\/bin\/bash/);
    expect(HYDRA_ROCE_ECMP_SH).toContain('rail_a');
    expect(HYDRA_ROCE_ECMP_SH).toContain('rail_b');
  });

  // Script and unit bound the same wait from files that can't share a constant: if TimeoutStartSec <= the script's
  // wait, systemd kills the oneshot mid-wait on a slow-link boot and the ECMP routes are never installed.
  it("hydra-roce-ecmp.service's TimeoutStartSec leaves headroom over the script's default link wait", () => {
    const waitDefault = Number(/HYDRA_ROCE_ECMP_WAIT_S:-(\d+)\}/.exec(HYDRA_ROCE_ECMP_SH)?.[1]);
    const timeoutStartSec = Number(/^TimeoutStartSec=(\d+)$/m.exec(HYDRA_ROCE_ECMP_SERVICE)?.[1]);
    expect(waitDefault).toBeGreaterThan(0);
    expect(timeoutStartSec).toBeGreaterThan(waitDefault + 60);
  });
});
