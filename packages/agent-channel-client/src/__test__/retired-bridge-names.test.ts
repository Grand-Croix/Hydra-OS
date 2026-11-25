// Pins the one-release compatibility promise of this package: the hosts-block writer keeps its old
// export and behaves identically, so an importer that has not moved yet compiles and works unchanged.
// A later edit that drops the alias fails here.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// Through the package entry a consumer imports, so dropping either name from the barrel fails here too.
import { writeBridgeHostsBlock, writeZctrlHostsBlock } from '../index';

describe('retired bridge names', () => {
  let dir: string;
  let hostsPath: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'agent-hosts-'));
    hostsPath = join(dir, 'hosts');
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('keeps the hosts-block writer as the same function', () => {
    expect(writeBridgeHostsBlock).toBe(writeZctrlHostsBlock);
  });

  it('writes through the old name and keeps the wire markers', async () => {
    writeFileSync(hostsPath, '127.0.0.1\tlocalhost\n');
    await writeBridgeHostsBlock(hostsPath, readFileSync(hostsPath, 'utf8'), [
      { ip: '10.0.0.231', hostname: 'zctrl-a' },
    ]);
    const out = readFileSync(hostsPath, 'utf8');
    expect(out).toContain('# BEGIN BROKKR BRIDGE ENTRIES');
    expect(out).toContain('10.0.0.231\tzctrl-a');
    expect(out).toContain('# END BROKKR BRIDGE ENTRIES');
  });
});
