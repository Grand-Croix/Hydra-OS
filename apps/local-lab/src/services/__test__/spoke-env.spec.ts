import { readFileSync } from 'node:fs';

import { execBodyFrom, SPOKE_NIX } from './spoke-nix';

const spokeNix = (): string => readFileSync(SPOKE_NIX, 'utf8');
const bridgeExecBody = (): string => execBodyFrom(spokeNix(), spokeNix().indexOf('mkBridge ='));

describe('the bridge reads the fleet network when it starts', () => {
  it('bakes no BMC cidr into the bridge env at eval', () => {
    expect(spokeNix()).not.toContain('SIM_BMC_CIDR = config.fleet.network');
  });

  it('reads the staged fleet file from the bridge exec', () => {
    expect(bridgeExecBody()).toContain('LOCAL_FLEET_PATH');
  });

  it('exports both values the network decides from the exec', () => {
    expect(bridgeExecBody()).toMatch(/export SIM_BMC_CIDR=/);
    expect(bridgeExecBody()).toMatch(/export BRIDGE_URL=/);
  });

  it('keeps the eval-time gateway only as the fallback', () => {
    expect(bridgeExecBody()).toContain(':-${P.hosts.dataPlaneGateway}');
  });

  it('takes the bare-metal BRIDGE_URL from the process environment, not an eval-time branch in the exec', () => {
    expect(bridgeExecBody()).not.toContain('if bm then ifaceIp');
    expect(bridgeExecBody()).toMatch(/export BRIDGE_URL="''\$\{BRIDGE_URL:-/);
    expect(spokeNix()).toMatch(/optionalAttrs bm \{\s*BRIDGE_URL = "http:\/\/\$\{ifaceIp\}/);
  });
});
