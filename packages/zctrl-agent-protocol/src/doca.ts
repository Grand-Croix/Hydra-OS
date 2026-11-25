// Keyrings that sign the DOCA apt repos. The zone controller tags each DOCA version with one of these and the agent
// trusts all of them, so a release signed by a new key can't be added on one side only.
export const DOCA_APT_KEYRINGS = {
  mellanox: {
    url: 'https://linux.mellanox.com/public/repo/doca/GPG-KEY-Mellanox.pub',
    path: '/etc/apt/trusted.gpg.d/GPG-KEY-Mellanox.pub',
    armored: true,
  },
  nvidiaDocaHost: {
    url: 'https://linux.mellanox.com/public/repo/doca/public_keys/nvidia-doca-debian-gpg-public-key.gpg',
    path: '/etc/apt/keyrings/nvidia-doca-host.gpg',
    armored: false,
  },
} as const;
export type DocaAptKeyring = keyof typeof DOCA_APT_KEYRINGS;
