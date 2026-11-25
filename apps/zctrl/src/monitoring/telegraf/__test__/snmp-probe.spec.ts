import * as snmp from 'net-snmp';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { SnmpParams } from '../../../snmp/auth';
import { SnmpError } from '../../../snmp/client';
import { SnmpProbe, type SnmpProbeTarget } from '../snmp-probe';

const V3 = {
  user: 'brokkr',
  authProtocol: 'SHA256' as const,
  authPass: 'auth-pass',
  privProtocol: 'AES128' as const,
  privPass: 'priv-pass',
};
const V3_PDU: SnmpProbeTarget = {
  deviceId: 'pdu-v3',
  ip: '10.0.0.10',
  snmp: { version: '3', v3: V3 },
  sharedCommunity: true,
};
const V2_PDU: SnmpProbeTarget = { deviceId: 'pdu-v2', ip: '10.0.0.11', snmp: null, sharedCommunity: true };
const V2C_SWITCH: SnmpProbeTarget = {
  deviceId: 'sw-v2c',
  ip: '10.100.0.5',
  snmp: { version: '2c', community: 'loc-comm' },
  sharedCommunity: false,
};
const V3_SWITCH: SnmpProbeTarget = { ...V3_PDU, deviceId: 'sw-v3', sharedCommunity: false };

const usmRejection = () =>
  new SnmpError('wrongDigests', {
    cause: Object.assign(new Error('wrongDigests'), { code: snmp.ResponseInvalidCode.EAuthFailure }),
  });
const timeout = () => new SnmpError('Request timed out', { cause: new Error('Request timed out') });

const get = vi.fn<(target: string, port: number, oids: string[], params: SnmpParams) => Promise<unknown[]>>();
const record = vi.fn();
const logger = { info: vi.fn().mockResolvedValue(undefined), warning: vi.fn().mockResolvedValue(undefined) };

function make(community: string | null = 'public'): SnmpProbe {
  return new SnmpProbe({ get: get as never }, community, { record }, logger, '');
}

const replyBy = (byVersion: Partial<Record<string, () => Error | null>>) =>
  get.mockImplementation(async (_t, _p, _o, params) => {
    const error = byVersion[params.version]?.() ?? null;
    if (error !== null) throw error;
    return [];
  });

beforeEach(() => {
  get.mockReset();
  record.mockReset();
  logger.warning.mockClear();
});

describe('SnmpProbe', () => {
  it('reads sysObjectID over v3 with the sealed USM credentials', async () => {
    replyBy({});
    await make().probeAll([V3_PDU]);

    expect(get).toHaveBeenCalledWith('10.0.0.10', 161, ['1.3.6.1.2.1.1.2.0'], {
      version: '3',
      username: 'brokkr',
      security_level: 'authPriv',
      auth_protocol: 'SHA256',
      auth_passphrase: 'auth-pass',
      priv_protocol: 'AES128',
      priv_passphrase: 'priv-pass',
    });
    expect(record).toHaveBeenCalledWith('pdu-v3', 'success', expect.any(Number));
  });

  it('probes an authNoPriv secret with no privacy settings and classifies its rejection the same way', async () => {
    const authNoPriv: SnmpProbeTarget = {
      ...V3_PDU,
      snmp: { version: '3', v3: { user: 'brokkr', authProtocol: 'SHA', authPass: 'auth-pass' } },
    };
    replyBy({});
    await make().probeAll([authNoPriv]);

    expect(get).toHaveBeenCalledWith('10.0.0.10', 161, ['1.3.6.1.2.1.1.2.0'], {
      version: '3',
      username: 'brokkr',
      security_level: 'authNoPriv',
      auth_protocol: 'SHA',
      auth_passphrase: 'auth-pass',
      priv_protocol: undefined,
      priv_passphrase: undefined,
    });
    expect(record).toHaveBeenCalledWith('pdu-v3', 'success', expect.any(Number));

    replyBy({ '3': usmRejection });
    await make().probeAll([authNoPriv]);

    expect(record).toHaveBeenLastCalledWith('pdu-v3', 'auth_reject', expect.any(Number));
  });

  it('reports a USM rejection as auth_reject without falling back to v2c', async () => {
    replyBy({ '3': usmRejection });
    await make().probeAll([V3_PDU]);

    expect(record).toHaveBeenCalledWith('pdu-v3', 'auth_reject', expect.any(Number));
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('reports a PDU that answers v2c but ignores v3 as auth_reject and warns once', async () => {
    replyBy({ '3': timeout });
    const probe = make();
    await probe.probeAll([V3_PDU]);
    await probe.probeAll([V3_PDU]);

    expect(record.mock.calls.map(([, outcome]) => outcome)).toEqual(['auth_reject', 'auth_reject']);
    expect(logger.warning).toHaveBeenCalledTimes(1);
  });

  it('reports silence on both versions as unreachable', async () => {
    replyBy({ '3': timeout, '2c': timeout });
    await make().probeAll([V3_PDU, V2_PDU]);

    expect(record).toHaveBeenCalledWith('pdu-v3', 'unreachable', expect.any(Number));
    expect(record).toHaveBeenCalledWith('pdu-v2', 'unreachable', expect.any(Number));
  });

  it('probes a PDU without a v3 secret over v2c with the shared community', async () => {
    replyBy({});
    await make().probeAll([V2_PDU]);

    expect(get).toHaveBeenCalledWith('10.0.0.11', 161, ['1.3.6.1.2.1.1.2.0'], { version: '2c', community: 'public' });
    expect(record).toHaveBeenCalledWith('pdu-v2', 'success', expect.any(Number));
  });

  it('keeps the sysObjectID a device answered with until the device leaves, so an unlabelled PDU can be matched to a profile', async () => {
    get.mockResolvedValue([{ oid: '1.3.6.1.2.1.1.2.0', type: 'ObjectIdentifier', value: '1.3.6.1.4.1.52251.10.1.7' }]);
    const probe = make();
    await probe.probeAll([V2_PDU, V3_PDU]);

    expect(probe.vendorOidOf('pdu-v2')).toBe('1.3.6.1.4.1.52251.10.1.7');
    expect(probe.vendorOidOf('pdu-v3')).toBe('1.3.6.1.4.1.52251.10.1.7');

    replyBy({ '2c': timeout });
    await probe.probeAll([V2_PDU]);
    expect(probe.vendorOidOf('pdu-v2')).toBe('1.3.6.1.4.1.52251.10.1.7');

    probe.schedule([V3_PDU], 0, 45_000);
    expect(probe.vendorOidOf('pdu-v2')).toBeUndefined();
  });

  it('asks an unidentified PDU on a stock net-snmp agent for every detect oid in one request and keeps the one it answers', async () => {
    const detectOids = ['1.3.6.1.4.1.318.1.1.12.1.7.0', '1.3.6.1.4.1.4779.1.1.1.0'];
    get.mockImplementation(async (_t, _p, oids) =>
      oids[0] === '1.3.6.1.2.1.1.2.0'
        ? [{ oid: oids[0], type: 'ObjectIdentifier', value: '1.3.6.1.4.1.8072.3.2.10' }]
        : [
            { oid: detectOids[0], type: 'NoSuchObject', value: '' },
            { oid: detectOids[1], type: 'OctetString', value: '5.20.01' },
          ],
    );
    const probe = new SnmpProbe({ get: get as never }, 'public', { record }, logger, '', detectOids);
    const unidentified = { ...V2_PDU, unidentified: true };
    await probe.probeAll([unidentified, V3_PDU]);

    expect(get).toHaveBeenCalledWith('10.0.0.11', 161, detectOids, { version: '2c', community: 'public' });
    expect(probe.vendorOidOf('pdu-v2')).toBe('1.3.6.1.4.1.4779.1.1.1.0');
    expect(probe.vendorOidOf('pdu-v3')).toBe('1.3.6.1.4.1.8072.3.2.10');
    expect(record).toHaveBeenCalledWith('pdu-v2', 'success', expect.any(Number));
  });

  it('asks a detect-identified PDU again each probe, keeping its answer through a lost request until a swapped-in unit names another vendor', async () => {
    const detectOids = ['1.3.6.1.4.1.318.1.1.12.1.7.0', '1.3.6.1.4.1.4779.1.1.1.0'];
    let serving: string | null = '1.3.6.1.4.1.4779.1.1.1.0';
    get.mockImplementation(async (_t, _p, oids) => {
      if (oids[0] === '1.3.6.1.2.1.1.2.0') {
        return [{ oid: oids[0], type: 'ObjectIdentifier', value: '1.3.6.1.4.1.8072.3.2.10' }];
      }
      if (serving === null) throw timeout();
      return detectOids.map((oid) => ({ oid, type: oid === serving ? 'Integer' : 'NoSuchObject', value: '' }));
    });
    const probe = new SnmpProbe({ get: get as never }, 'public', { record }, logger, '', detectOids);
    await probe.probeAll([{ ...V2_PDU, unidentified: true }]);
    expect(probe.vendorOidOf('pdu-v2')).toBe('1.3.6.1.4.1.4779.1.1.1.0');

    serving = null;
    await probe.probeAll([V2_PDU]);
    expect(probe.vendorOidOf('pdu-v2')).toBe('1.3.6.1.4.1.4779.1.1.1.0');

    serving = '1.3.6.1.4.1.318.1.1.12.1.7.0';
    await probe.probeAll([V2_PDU]);
    expect(probe.vendorOidOf('pdu-v2')).toBe('1.3.6.1.4.1.318.1.1.12.1.7.0');
  });

  it('falls back to the sysObjectID and still reports success when no detect oid answers or the request fails', async () => {
    const detectOids = ['1.3.6.1.4.1.4779.1.1.1.0'];
    const sysObjectId = [{ oid: '1.3.6.1.2.1.1.2.0', type: 'ObjectIdentifier', value: '1.3.6.1.4.1.8072.3.2.10' }];
    const probe = new SnmpProbe({ get: get as never }, 'public', { record }, logger, '', detectOids);
    const unidentified = { ...V2_PDU, unidentified: true };

    get.mockImplementation(async (_t, _p, oids) =>
      oids[0] === '1.3.6.1.2.1.1.2.0' ? sysObjectId : [{ oid: detectOids[0], type: 'NoSuchInstance', value: '' }],
    );
    await probe.probeAll([unidentified]);
    expect(probe.vendorOidOf('pdu-v2')).toBe('1.3.6.1.4.1.8072.3.2.10');

    get.mockImplementation(async (_t, _p, oids) => {
      if (oids[0] === '1.3.6.1.2.1.1.2.0') return sysObjectId;
      throw timeout();
    });
    await probe.probeAll([unidentified]);
    expect(record).toHaveBeenLastCalledWith('pdu-v2', 'success', expect.any(Number));
    expect(get).toHaveBeenCalledTimes(4);
  });

  it('records nothing for a v2c PDU when no community is configured', async () => {
    await make(null).probeAll([V2_PDU]);

    expect(get).not.toHaveBeenCalled();
    expect(record).not.toHaveBeenCalled();
  });

  it('probes each PDU at most once per probe interval however often the publisher ticks', async () => {
    replyBy({});
    const probe = make();
    probe.schedule([V2_PDU], 1_000_000, 45_000);
    await vi.waitFor(() => expect(record).toHaveBeenCalledTimes(1));
    probe.schedule([V2_PDU], 1_044_000, 45_000);
    probe.schedule([V2_PDU], 1_045_000, 45_000);
    await vi.waitFor(() => expect(record).toHaveBeenCalledTimes(2));

    expect(get).toHaveBeenCalledTimes(2);
  });

  it('probes a switch with the v2c community from its own secret', async () => {
    replyBy({});
    await make().probeAll([V2C_SWITCH]);

    expect(get).toHaveBeenCalledWith('10.100.0.5', 161, ['1.3.6.1.2.1.1.2.0'], {
      version: '2c',
      community: 'loc-comm',
    });
    expect(record).toHaveBeenCalledWith('sw-v2c', 'success', expect.any(Number));
  });

  it('never tries the shared PDU community on a switch', async () => {
    replyBy({ '3': timeout });
    await make().probeAll([V3_SWITCH, { ...V2_PDU, deviceId: 'sw-none', sharedCommunity: false }]);

    expect(get).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledExactlyOnceWith('sw-v3', 'unreachable', expect.any(Number));
  });
});
