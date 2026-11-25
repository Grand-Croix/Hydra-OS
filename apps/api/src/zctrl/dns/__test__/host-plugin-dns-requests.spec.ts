import { describe, expect, it, vi } from 'vitest';
import { HostPluginDnsRequests } from '../host-plugin-dns-requests';

function makeHost(config: boolean, records: boolean) {
  const configPublisher = { publishZoneDnsConfig: vi.fn().mockResolvedValue(config) };
  const recordsPublisher = { republishForZone: vi.fn().mockResolvedValue(records) };
  return {
    host: new HostPluginDnsRequests(configPublisher as never, recordsPublisher as never),
    configPublisher,
    recordsPublisher,
  };
}

describe('HostPluginDnsRequests', () => {
  it('republishes both zone DNS atoms', async () => {
    const { host, configPublisher, recordsPublisher } = makeHost(true, true);

    await expect(host.republishZone({ zoneId: 'zone-1' })).resolves.toEqual({ published: true });
    expect(configPublisher.publishZoneDnsConfig).toHaveBeenCalledWith('zone-1');
    expect(recordsPublisher.republishForZone).toHaveBeenCalledWith('zone-1');
  });

  it('reports a failed records publish', async () => {
    await expect(makeHost(true, false).host.republishZone({ zoneId: 'zone-1' })).resolves.toEqual({ published: false });
  });
});
