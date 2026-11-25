// Proves: a supplier commissions new servers into a zone — scan its management subnets through the zone controller, enter BMC credentials, and watch each device reach Done or Failed.
// Setup: stubbed until CI runs the local sim — needs nodes seeded as commissioning (51-commissioning-devices.py) and a running zone controller.
import { test } from '@e2e-dev/web';

test.describe(
  'commissioning servers into a zone',
  { skip: 'needs the local sim (seeded commissioning nodes and a zone controller) running in CI' },
  () => {
    test("Commission Servers opens the wizard with the zone's management subnets, and a member never sees it", async () => {});

    test('scanning a subnet shows its progress, then lists the BMCs found as known or new with a hosts-scanned summary', async () => {});

    test('a subnet that fails to scan shows a partial-scan warning naming it, and rescanning retries it', async () => {});

    test('commissioning a new device with BMC credentials, and optionally a Live OS, shows each stage until Done', async () => {});

    test('the commissioned server appears in Servers with its discovered hardware', async () => {});

    test('a device commissioned with wrong BMC credentials ends in Failed with a visible reason', async () => {});
  },
);
