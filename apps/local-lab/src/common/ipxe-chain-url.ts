import { PORTS } from '../ports';

/** Baked into the iPXE binaries and compared byte-for-byte against the served URL to detect a stale
 *  bake, so every site derives it here. */
export const ipxeChainBaseUrl = (uplink: { ip: string }): string => `http://${uplink.ip}:${PORTS.spoke.base}`;

/** The host a chain or BRIDGE_URL names; machines chain to the host, so the port is not compared. */
export const chainUrlHost = (url: string | undefined | null): string | null => {
  if (!url) return null;
  try {
    return new URL(url).hostname || null;
  } catch {
    return null;
  }
};
