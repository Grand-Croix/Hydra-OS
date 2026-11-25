import type { DocaAptKeyring } from '@repo/zctrl-agent-protocol';

export interface DeploymentConfig {
  defaultDistro: string;
  defaultVariant: string;
  defaultBootDevice: string;
}

let cachedDeployment: DeploymentConfig | null = null;

export function getDeploymentConfig(): DeploymentConfig {
  if (cachedDeployment === null) {
    cachedDeployment = { defaultDistro: 'ubuntu', defaultVariant: 'server', defaultBootDevice: 'pxe' };
  }
  return cachedDeployment;
}

export function resetDeploymentConfigForTests(): void {
  cachedDeployment = null;
}

// DOCA version per OS codename, the repo arches it publishes there, and the key that signs it. Only 3.4.0+ publish
// ubuntu26.04, and 3.4.0+ dropped ubuntu25.10 (3.5.0 also aarch64), so no single version covers every codename.
const DOCA_REPOS: Readonly<
  Record<string, { version: string; arches: ReadonlySet<string>; signingKey: DocaAptKeyring }>
> = {
  'ubuntu22.04': { version: '3.3.0', arches: new Set(['x86_64', 'aarch64', 'arm64-sbsa']), signingKey: 'mellanox' },
  'ubuntu24.04': { version: '3.3.0', arches: new Set(['x86_64', 'aarch64', 'arm64-sbsa']), signingKey: 'mellanox' },
  'ubuntu25.10': { version: '3.3.0', arches: new Set(['x86_64', 'arm64-sbsa']), signingKey: 'mellanox' },
  'ubuntu26.04': { version: '3.5.0', arches: new Set(['x86_64', 'arm64-sbsa']), signingKey: 'nvidiaDocaHost' },
};

const CURTIN_ARCH_TO_DOCA_REPO_ARCH: Readonly<Record<string, string>> = {
  amd64: 'x86_64',
  arm64: 'arm64-sbsa',
};

function sortedReposRepr(): string {
  const tuples = Object.entries(DOCA_REPOS).flatMap(([codename, { arches }]) =>
    Array.from(arches).map((arch) => [codename, arch] as const),
  );
  tuples.sort((a, b) => {
    if (a[0] !== b[0]) return a[0] < b[0] ? -1 : 1;
    if (a[1] !== b[1]) return a[1] < b[1] ? -1 : 1;
    return 0;
  });
  return `[${tuples.map(([codename, arch]) => `('${codename}', '${arch}')`).join(', ')}]`;
}

export function getDocaRepoUrl(osCodename: string, curtinArch: string): string {
  const repoArch = CURTIN_ARCH_TO_DOCA_REPO_ARCH[curtinArch];
  if (repoArch === undefined) {
    throw new Error(`No DOCA repo arch mapping for curtin arch '${curtinArch}'`);
  }
  const repo = Object.hasOwn(DOCA_REPOS, osCodename) ? DOCA_REPOS[osCodename] : undefined;
  if (repo === undefined || !repo.arches.has(repoArch)) {
    throw new Error(`DOCA has no published repo for ${osCodename}/${repoArch}; supported: ${sortedReposRepr()}`);
  }
  return `https://linux.mellanox.com/public/repo/doca/${repo.version}/${osCodename}/${repoArch}/`;
}
