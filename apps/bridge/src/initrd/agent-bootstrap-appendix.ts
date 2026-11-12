import { appendableNewcArchive } from './newc-archive.js';

export const AGENT_BOOTSTRAP_TOKEN_PATH = '/opt/brokkr/bootstrap.token';

// init-bottom copies the initramfs /brokkr tree onto the real root, so the agent finds it at the path above.
const AGENT_BOOTSTRAP_TOKEN_ENTRY = `brokkr${AGENT_BOOTSTRAP_TOKEN_PATH}`;

export function agentBootstrapAppendix(imageBytes: number, token: string): Buffer {
  return appendableNewcArchive(imageBytes, [
    { name: AGENT_BOOTSTRAP_TOKEN_ENTRY, mode: 0o600, data: Buffer.from(`${token}\n`, 'utf-8') },
  ]);
}
