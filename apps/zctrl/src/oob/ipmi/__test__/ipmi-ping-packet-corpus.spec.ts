import { describe, expect, it } from 'vitest';

import { loadCorpus } from '../../../__test__/load-corpus';
import {
  buildIpmiPingPacket,
  IPMI_AUTH_TYPE_NONE,
  IPMI_BMC_IPMB_LUN,
  IPMI_CHANNEL_CURRENT,
  IPMI_CMD_GET_CHANNEL_AUTH_CAPABILITIES,
  IPMI_NET_FN_APP_RQ,
  IPMI_NET_FN_APP_RS,
  IPMI_PRIVILEGE_LEVEL_USER,
  IPMI_SLAVE_ADDRESS_BMC,
  ipmiChecksum,
  isValidIpmiResponse,
  RMCP_CLASS_IPMI,
  RMCP_SEQ_NO_ACK,
  RMCP_VERSION_1_0,
} from '../ping';

interface PacketVector {
  name: string;
  sequence_number: number;
  expected_hex: string;
  expected_length: number;
  notes: string;
}

interface ChecksumVector {
  name: string;
  input_hex: string;
  expected: number;
  notes: string;
}

interface ResponseVector {
  name: string;
  input_hex: string;
  expected: boolean;
  notes: string;
}

interface IpmiPingCorpus {
  version: string;
  constants: Record<string, number>;
  vectors: {
    build_ipmi_ping_packet: PacketVector[];
    ipmi_checksum: ChecksumVector[];
    is_valid_ipmi_response: ResponseVector[];
  };
}

const corpus = loadCorpus<IpmiPingCorpus>({
  name: 'ipmi-ping-packet-v1',
  sha256: '23741f703193758ee89c68513c03bb4b4310adfb3e1057af91d9b0011b8bba85',
  minVectors: {},
});

const EXPORTED_CONSTANTS: Record<string, number> = {
  RMCP_VERSION_1_0,
  RMCP_SEQ_NO_ACK,
  RMCP_CLASS_IPMI,
  IPMI_AUTH_TYPE_NONE,
  IPMI_SLAVE_ADDRESS_BMC,
  IPMI_NET_FN_APP_RQ,
  IPMI_NET_FN_APP_RS,
  IPMI_BMC_IPMB_LUN,
  IPMI_CMD_GET_CHANNEL_AUTH_CAPABILITIES,
  IPMI_CHANNEL_CURRENT,
  IPMI_PRIVILEGE_LEVEL_USER,
};

const canonicalPacket = buildIpmiPingPacket(0);

describe('ipmi-ping-packet-v1 corpus — integrity', () => {
  it('keeps at least 9 packet, 8 checksum and 12 response vectors', () => {
    expect(corpus.vectors.build_ipmi_ping_packet.length).toBeGreaterThanOrEqual(9);
    expect(corpus.vectors.ipmi_checksum.length).toBeGreaterThanOrEqual(8);
    expect(corpus.vectors.is_valid_ipmi_response.length).toBeGreaterThanOrEqual(12);
  });
});

describe('ipmi-ping-packet-v1 corpus — constants', () => {
  it.each(Object.entries(EXPORTED_CONSTANTS))('%s matches the python constant', (name, value) => {
    expect(value).toBe(corpus.constants[name]);
  });

  it('PACKET_LENGTH_BYTES equals the built packet length', () => {
    expect(canonicalPacket.length).toBe(corpus.constants.PACKET_LENGTH_BYTES);
  });

  it('MSG_LEN_FIELD equals byte 13', () => {
    expect(canonicalPacket[13]).toBe(corpus.constants.MSG_LEN_FIELD);
  });

  it('REQUESTER_SOFTWARE_ID equals byte 17', () => {
    expect(canonicalPacket[17]).toBe(corpus.constants.REQUESTER_SOFTWARE_ID);
  });
});

describe('ipmi-ping-packet-v1 corpus — parity', () => {
  it.each(corpus.vectors.build_ipmi_ping_packet.map((v) => [v.name, v] as const))('packet: %s', (_name, vector) => {
    const packet = buildIpmiPingPacket(vector.sequence_number);

    expect(packet.toString('hex'), vector.notes).toBe(vector.expected_hex);
    expect(packet.length).toBe(vector.expected_length);
  });

  it.each(corpus.vectors.ipmi_checksum.map((v) => [v.name, v] as const))('checksum: %s', (_name, vector) => {
    expect(ipmiChecksum([...Buffer.from(vector.input_hex, 'hex')]), vector.notes).toBe(vector.expected);
  });

  it.each(corpus.vectors.is_valid_ipmi_response.map((v) => [v.name, v] as const))('response: %s', (_name, vector) => {
    expect(isValidIpmiResponse(Buffer.from(vector.input_hex, 'hex')), vector.notes).toBe(vector.expected);
  });
});
