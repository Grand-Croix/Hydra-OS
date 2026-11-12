// Proves: the retired server tab links redirect to the tab that replaced them, keeping their query.
// Setup: read-only against the seeded cpu-2.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { NETWORKED_SERVER, signInAsOwner } from '../support/servers.js';

const REDIRECTS: [string, RegExp][] = [
  ['interfaces', /\/networking\?phase=live$/],
  ['netplan?phase=deploy', /\/networking\?phase=deploy$/],
  ['health', /\/diagnostics$/],
  ['boot', /\/diagnostics$/],
  ['job-logs?job=verify-job', /\/jobs\?job=verify-job$/],
  ['decommission', /\/settings$/],
];

test(
  'old server tab links redirect to the tab that replaced them',
  { timeout: 240_000 },
  async ({ app, screen, browser }) => {
    await signInAsOwner(app, screen);
    for (const [old, replacement] of REDIRECTS) {
      await app.open(`/dcim/servers/${NETWORKED_SERVER}/${old}`);
      await expect(browser).toHaveURL(new RegExp(`/dcim/servers/${NETWORKED_SERVER}${replacement.source}`), {
        timeout: 30_000,
      });
    }
  },
);
