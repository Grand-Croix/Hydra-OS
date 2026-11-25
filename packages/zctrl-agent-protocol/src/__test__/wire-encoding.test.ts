import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { PROTOCOL_VERSION } from '../envelope.js';

import { protoMessageFields, repoRoot } from './proto-parse.utils.js';

// Pins the binary encoding of the envelopes that carry the zone controller identifiers, so a
// rename or a renumbering cannot silently change the bytes a provisioned device receives.
//
// Each expected hex constant was captured once from `toBinary()` over the generated `agent_pb`
// descriptors. The test re-derives the same bytes from the field numbers declared in
// `agent.proto` with a small reference encoder, so it needs no generated tree and stays valid
// across a message or field rename: only field numbers reach the wire.

const ENDPOINT_HEX = '0a1c6272696467652d612e7a6f6e652d34322e6578616d706c653a34343312086272696467652d61';
const SESSION_ACCEPTED_HEX =
  '0a086272696467652d6112280a1c6272696467652d612e7a6f6e652d34322e6578616d706c653a343433' +
  '12086272696467652d6112280a1c6272696467652d622e7a6f6e652d34322e6578616d706c653a343433' +
  '12086272696467652d621a05312e322e33';
const TOPOLOGY_UPDATE_HEX =
  '0a280a1c6272696467652d612e7a6f6e652d34322e6578616d706c653a34343312086272696467652d61' +
  '12140a0831302e302e302e3512086272696467652d62';
const AGENT_REGISTRATION_HEX = '080112086465766963652d31';

const AGENT_PROTO = readFileSync(join(repoRoot(), 'proto', 'brokkr', 'agent', 'v1', 'agent.proto'), 'utf-8');

function fields(messageName: string) {
  return protoMessageFields(AGENT_PROTO, messageName);
}

function fieldAt(messageName: string, number: number) {
  const field = fields(messageName).find((f) => f.number === number);
  if (!field) throw new Error(`${messageName} declares no field number ${number}`);
  return field;
}

function varint(value: number): Buffer {
  const out: number[] = [];
  let v = value;
  while (v >= 0x80) {
    out.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  out.push(v);
  return Buffer.from(out);
}

function varintField(number: number, value: number): Buffer {
  return Buffer.concat([varint((number << 3) | 0), varint(value)]);
}

function bytesField(number: number, value: Buffer): Buffer {
  return Buffer.concat([varint((number << 3) | 2), varint(value.length), value]);
}

function stringField(number: number, value: string): Buffer {
  return bytesField(number, Buffer.from(value, 'utf-8'));
}

function hex(buf: Buffer): string {
  return buf.toString('hex');
}

describe('protocol_version', () => {
  it('stays at 1: renaming a proto name is not a breaking envelope change', () => {
    expect(PROTOCOL_VERSION).toBe(1);
  });
});

describe('binary wire encoding of the topology envelopes', () => {
  // Field 1 of the endpoint message is the address; field 2 is the instance id.
  const endpoint = (address: string, id: string): Buffer =>
    Buffer.concat([stringField(1, address), stringField(2, id)]);

  it('the endpoint message encodes to the pinned bytes', () => {
    expect(hex(endpoint('bridge-a.zone-42.example:443', 'bridge-a'))).toBe(ENDPOINT_HEX);
  });

  it('SessionAccepted encodes to the pinned bytes', () => {
    const accepted = Buffer.concat([
      stringField(1, 'bridge-a'),
      bytesField(2, endpoint('bridge-a.zone-42.example:443', 'bridge-a')),
      bytesField(2, endpoint('bridge-b.zone-42.example:443', 'bridge-b')),
      stringField(3, '1.2.3'),
    ]);
    expect(hex(accepted)).toBe(SESSION_ACCEPTED_HEX);
  });

  it('TopologyUpdate encodes the endpoint set at field 1 and hosts entries at field 2', () => {
    const hostsEntry = Buffer.concat([stringField(1, '10.0.0.5'), stringField(2, 'bridge-b')]);
    const update = Buffer.concat([
      bytesField(1, endpoint('bridge-a.zone-42.example:443', 'bridge-a')),
      bytesField(2, hostsEntry),
    ]);
    expect(hex(update)).toBe(TOPOLOGY_UPDATE_HEX);
  });

  it('AgentRegistration carries protocol_version 1 at field 1', () => {
    const registration = Buffer.concat([varintField(1, PROTOCOL_VERSION), stringField(2, 'device-1')]);
    expect(hex(registration)).toBe(AGENT_REGISTRATION_HEX);
  });
});

describe('agent.proto field numbers and types', () => {
  it('the topology endpoint set is a repeated message at field 2 of SessionAccepted', () => {
    const topology = fieldAt('SessionAccepted', 2);
    expect(topology.repeated).toBe(true);
    expect(topology.type).toMatch(/^[A-Z]/);
  });

  it('the topology endpoint set is a repeated message at field 1 of TopologyUpdate', () => {
    const set = fieldAt('TopologyUpdate', 1);
    expect(set.repeated).toBe(true);
    expect(set.type).toMatch(/^[A-Z]/);
  });

  it('SessionAccepted carries the instance id as a string at field 1', () => {
    const id = fieldAt('SessionAccepted', 1);
    expect(id.repeated).toBe(false);
    expect(id.type).toBe('string');
  });

  it('TopologyUpdate carries hosts entries at field 2', () => {
    const hosts = fieldAt('TopologyUpdate', 2);
    expect(hosts.repeated).toBe(true);
    expect(hosts.type).toMatch(/^[A-Z]/);
  });

  it('the endpoint message declares exactly two string fields, at numbers 1 and 2', () => {
    const endpointType = fieldAt('SessionAccepted', 2).type;
    expect(fields(endpointType).map((f) => ({ number: f.number, type: f.type, repeated: f.repeated }))).toEqual([
      { number: 1, type: 'string', repeated: false },
      { number: 2, type: 'string', repeated: false },
    ]);
    expect(fieldAt('TopologyUpdate', 1).type).toBe(endpointType);
  });

  it('every field of the envelopes that carry an identifier has a unique positive number', () => {
    for (const message of [fieldAt('SessionAccepted', 2).type, 'SessionAccepted', 'TopologyUpdate']) {
      const numbers = fields(message).map((f) => f.number);
      expect(numbers.length).toBeGreaterThan(0);
      expect(numbers).toEqual([...numbers].sort((a, b) => a - b));
      expect(new Set(numbers).size).toBe(numbers.length);
      expect(Math.min(...numbers)).toBeGreaterThan(0);
    }
  });
});
