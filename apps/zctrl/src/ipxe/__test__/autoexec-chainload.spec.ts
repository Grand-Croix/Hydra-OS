import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { IPXE_CHAIN_STAMP_FILENAME } from '../../startup/ipxe-build-assert.js';

const ZCTRL_ROOT = resolve(__dirname, '../../..');
const BAKED_CHAIN_LITERAL = 'https://brokkr.lan/api/chain';

function autoexec(): string {
  return readFileSync(resolve(ZCTRL_ROOT, 'boot/ipxe/autoexec-chainload.ipxe'), 'utf8');
}

function dockerfile(): string {
  return readFileSync(resolve(ZCTRL_ROOT, 'Dockerfile'), 'utf8');
}

describe('autoexec-chainload.ipxe baked chain host', () => {
  it('beacons a chain failure to the baked chain host', () => {
    const script = autoexec();
    expect(script).toContain(
      `imgfetch --name beacon "${BAKED_CHAIN_LITERAL}-unreachable?mac=\${netX/mac:hexhyp}&attempts=\${max_attempts}"`,
    );
    expect(script).not.toContain('${next-server}');
  });

  it('prints the baked chain url in the boot banner', () => {
    expect(autoexec()).toContain(`Chain URL:    ${BAKED_CHAIN_LITERAL}`);
  });

  it('ships a chain stamp naming the baked chain base url beside the ipxe binaries', () => {
    expect(dockerfile()).toContain(
      `printf '{"chain_base_url":"%s"}\\n' "\${CHAIN_BASE_URL}" > /export/${IPXE_CHAIN_STAMP_FILENAME}`,
    );
    expect(dockerfile()).toContain(`/opt/brokkr/ipxe-builds/${IPXE_CHAIN_STAMP_FILENAME}`);
  });

  it('keeps every chain endpoint on the literal the image build rewrites', () => {
    const script = autoexec();
    const hostHits = script.match(/https:\/\/brokkr\.lan[^\s"]*/g) ?? [];
    expect(hostHits.length).toBeGreaterThanOrEqual(3);
    for (const hit of hostHits) {
      expect(hit.startsWith(BAKED_CHAIN_LITERAL)).toBe(true);
    }
    expect(dockerfile()).toContain(`sed -i "s|${BAKED_CHAIN_LITERAL}|\${CHAIN_BASE_URL}/api/chain|g"`);
  });
});

describe('boot artifact banner bytes', () => {
  // These strings are compiled into the iPXE binary and the live initrd; they keep master's bytes.
  it('keeps the banner echoed by the embedded autoexec', () => {
    expect(autoexec()).toContain('\necho Brokkr Bridge iPXE\n');
  });

  it('keeps the iPXE product tag line', () => {
    const branding = readFileSync(resolve(ZCTRL_ROOT, 'boot/ipxe/config/branding.h'), 'utf8');
    expect(branding).toContain('#define PRODUCT_TAG_LINE "Bridge Network Boot"\n');
  });

  it('keeps the hint lines of the live initrd issue banner', () => {
    const issue = readFileSync(resolve(ZCTRL_ROOT, 'boot/initrd-live/brokkr/etc/issue'), 'utf8');
    expect(issue).toContain('ensure brokkr.lan pointing to Bridge API.\n');
    expect(issue).toContain('- Check bridge services are all healthy.\n');
    expect(issue).toContain('- Check Bridge API logs for errors.\n');
  });

  it('keeps the comment lines of the templates rendered to devices', () => {
    const asset = (rel: string): string => readFileSync(resolve(ZCTRL_ROOT, 'assets', rel), 'utf8');
    expect(asset('ipxe/brokkr_live.ipxe.njk')).toContain('so the bridge records it per boot.\n');
    expect(asset('ipxe/retry.ipxe.njk')).toContain('# (embedded by the bridge below), so after');
    expect(asset('initrd/brokkr-discovery/brokkr/opt/brokkr/agent.yaml.njk')).toContain(
      '# Dial bridges over plaintext h2c instead of TLS.',
    );
  });
});
