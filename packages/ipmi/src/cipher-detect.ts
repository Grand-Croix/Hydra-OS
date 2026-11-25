import { Logger } from '@nestjs/common';

import { buildBaseCommand } from './command.js';
import type { IPMIDevice } from './device.js';
import { withCipher } from './device.js';
import { run as transportRun } from './transport.js';

const logger = new Logger('adapter-ipmi-cipher');
const PROBE_TIMEOUT = 15;

export interface CipherResolution {
  found: boolean;
  cipher: string | null;
}

async function probeCipher(device: IPMIDevice, cipher: string | null): Promise<boolean> {
  const probeDevice = withCipher(device, cipher);
  const command = [...buildBaseCommand(probeDevice), 'power', 'status'];
  const result = await transportRun(command, probeDevice.password, PROBE_TIMEOUT, {
    cipherUsed: cipher,
    jobId: device.jobId,
  });
  if (result.ok) {
    logger.debug(`cipher ${cipher} ok for ${device.ip}`, device.jobId);
    return true;
  }
  logger.debug(`cipher ${cipher} failed for ${device.ip}: ${result.stderr.slice(0, 100)}`, device.jobId);
  return false;
}

// null is ipmitool's own default suite; the first candidate a `power status` succeeds with wins
export const CIPHER_DETECTION_LIST: readonly (string | number | null)[] = [null, 3, 17];

export async function detectCipher(
  device: IPMIDevice,
  candidates: readonly (string | number | null)[] = CIPHER_DETECTION_LIST,
): Promise<CipherResolution> {
  logger.log(`cipher detection for ${device.ip} (testing ${candidates.length})`, device.jobId);
  for (const cipher of candidates) {
    const cipherStr = cipher !== null ? String(cipher) : null;
    if (await probeCipher(device, cipherStr)) {
      logger.log(`detected working cipher for ${device.ip}: ${cipherStr}`, device.jobId);
      return { found: true, cipher: cipherStr };
    }
  }
  logger.error(`no working cipher for ${device.ip} after ${candidates.length} attempts`, device.jobId);
  return { found: false, cipher: null };
}
