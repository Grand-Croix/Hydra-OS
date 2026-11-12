import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { DeviceContext } from '../../../device-context/device-context.types';
import type { NetplanPhase } from '../../netplan.service';

// Netplan corpus fixtures: one anonymized DeviceContext plus the exact netplan it renders in each phase.
// src/scripts/netplan-corpus-capture.ts writes them; corpus/README.md describes the scenarios.

export const CORPUS_PHASES = ['live', 'deploy'] as const satisfies readonly NetplanPhase[];

// Addresses the renderer writes itself: the default route, the DNS fallback, the in-band fallback route and the
// bridge-primary route. Capture leaves them (and any block holding them) as they are and remaps everything else.
export const RENDERER_CONSTANT_IPV4: readonly string[] = ['0.0.0.0', '1.1.1.1', '8.8.8.8', '10.0.0.0', '10.2.0.1'];

// Where capture puts everything that isn't a renderer constant.
export const FAKE_PUBLIC_IPV4 = '100.64.0.0/10';
export const FAKE_IPV6_PREFIX = '2001:db8:';
export const FAKE_MAC_PREFIX = '02:';
export const FAKE_UUID_PREFIX = '00000000-0000-4000-8000-';
const PRIVATE_IPV4 = ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16'];

// Capture proved the renderer reads nothing beyond what a fixture keeps, so only the outline is checked here.
const DeviceContextOutline = z.custom<DeviceContext>(
  (value) =>
    isRecord(value) &&
    isRecord(value['device']) &&
    Array.isArray(value['device']['interfaces']) &&
    isRecord(value['ipam']) &&
    Array.isArray(value['tagAssignments']) &&
    Array.isArray(value['cabledInterfaceIds']) &&
    isRecord(value['prefixByIpId']),
  'context is not a DeviceContext',
);

const CorpusFixtureSchema = z.object({
  scenario: z.object({
    // what the device exercises
    summary: z.string().min(1),
    // the feature signature it was picked for
    features: z.record(z.unknown()),
    // set when the fixture was edited by hand to reach a rule no captured device exercises
    synthetic: z.string().min(1).optional(),
  }),
  context: DeviceContextOutline,
  // the exact netplan, one entry per line
  expected: z.object({ live: z.array(z.string()), deploy: z.array(z.string()) }),
});

export type CorpusFixture = z.infer<typeof CorpusFixtureSchema>;
export type CorpusScenario = CorpusFixture['scenario'];

// Dates are stored as { "$date": iso } so they come back as Date objects.
export function encodeCorpusFixture(fixture: CorpusFixture): string {
  return `${JSON.stringify(toJson(fixture), null, 2)}\n`;
}

export function decodeCorpusFixture(text: string): CorpusFixture {
  const raw: unknown = JSON.parse(text, (_key, value: unknown) =>
    isTaggedDate(value) ? new Date(value.$date) : value,
  );
  return CorpusFixtureSchema.parse(raw);
}

export function parseCorpusContext(value: unknown): DeviceContext {
  return DeviceContextOutline.parse(value);
}

export function expectedNetplan(fixture: CorpusFixture, phase: NetplanPhase): string {
  return fixture.expected[phase].join('\n');
}

export function splitNetplan(yaml: string): string[] {
  return yaml.split('\n');
}

export function loadCorpus(dir: string): Array<{ name: string; text: string; fixture: CorpusFixture }> {
  return readdirSync(dir)
    .filter((file) => file.endsWith('.json'))
    .sort()
    .map((file) => {
      const text = readFileSync(join(dir, file), 'utf8');
      return { name: file.replace(/\.json$/, ''), text, fixture: decodeCorpusFixture(text) };
    });
}

function toJson(value: unknown): unknown {
  if (value instanceof Date) return { $date: value.toISOString() };
  if (Array.isArray(value)) return value.map(toJson);
  if (value !== null && typeof value === 'object') {
    const proto: unknown = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      throw new Error(`cannot store a ${value.constructor.name} in a corpus fixture`);
    }
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, toJson(inner)]));
  }
  if (typeof value === 'bigint') throw new Error('cannot store a bigint in a corpus fixture');
  return value;
}

function isTaggedDate(value: unknown): value is { $date: string } {
  return isRecord(value) && Object.keys(value).length === 1 && typeof value['$date'] === 'string';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// --- leak guard ------------------------------------------------------------------------------------------------
//
// Fixtures are committed, so nothing real may survive capture: addresses must sit in the fake ranges (or be a
// renderer constant), MACs locally administered, UUIDs synthetic, and free text replaced or dropped.

const IPV4_PATTERN = /(?<![\d.])(\d{1,3}(?:\.\d{1,3}){3})(?![\d.])/g;
const MAC_PATTERN = /(?<![0-9a-f:])[0-9a-f]{2}(?:[:-][0-9a-f]{2}){5}(?![0-9a-f:])/gi;
const WHOLE_MAC_PATTERN = /^[0-9a-f]{2}(?:[:-][0-9a-f]{2}){5}$/i;
const UUID_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const IPV6_PATTERN = /^[0-9a-f]{0,4}(?::[0-9a-f]{0,4}){2,7}(?:\/\d{1,3})?$/i;
const DOMAIN_PATTERN = /[a-z0-9-]+\.(?:host|com|net|org|io|cloud|ai|lan|local|internal)\b/i;
// columns that carry free text or hardware identity; capture drops them
const FORBIDDEN_KEY =
  /serial|description|dnsName|email|nickname|location|site|region|lldp|sshKey|fingerprint|guid|uuid|assetTag|comments|^rd$|auth0|stripe|tenant/i;
const SYNTHETIC_NAME = /^(?:device|zone|vrf|vlan)-\d+$/;

export function findCorpusLeaks(fixture: unknown): string[] {
  const leaks: string[] = [];
  const visit = (value: unknown, path: string, parent: Record<string, unknown> | null, key: string): void => {
    if (Array.isArray(value)) {
      value.forEach((item, index) => visit(item, `${path}[${index}]`, parent, key));
      return;
    }
    if (isRecord(value)) {
      const record = value;
      for (const [childKey, child] of Object.entries(record)) {
        if (FORBIDDEN_KEY.test(childKey)) leaks.push(`${path}.${childKey}: field must be dropped`);
        checkString(childKey, `${path} key`);
        visit(child, `${path}.${childKey}`, record, childKey);
      }
      return;
    }
    if (typeof value !== 'string') return;
    checkString(value, path);
    if (key === 'name' && parent && !isInterface(parent) && !isSlugged(parent) && !SYNTHETIC_NAME.test(value)) {
      leaks.push(`${path}: name ${JSON.stringify(value)} is not synthetic`);
    }
  };
  const checkString = (text: string, path: string): void => {
    for (const [, address] of text.matchAll(IPV4_PATTERN)) {
      if (!isAllowedIpv4(address)) leaks.push(`${path}: address ${address} is outside the fake ranges`);
    }
    for (const [mac] of text.matchAll(MAC_PATTERN)) {
      if (!mac.toLowerCase().startsWith(FAKE_MAC_PREFIX)) leaks.push(`${path}: MAC ${mac} is not locally administered`);
    }
    for (const [uuid] of text.matchAll(UUID_PATTERN)) {
      if (!uuid.toLowerCase().startsWith(FAKE_UUID_PREFIX)) leaks.push(`${path}: UUID ${uuid} is not synthetic`);
    }
    const ipv6 = text.includes(':') && IPV6_PATTERN.test(text) && !WHOLE_MAC_PATTERN.test(text);
    if (ipv6 && !text.toLowerCase().startsWith(FAKE_IPV6_PREFIX)) {
      leaks.push(`${path}: IPv6 ${text} is outside ${FAKE_IPV6_PREFIX}:/32`);
    }
    if (DOMAIN_PATTERN.test(text)) leaks.push(`${path}: ${JSON.stringify(text)} looks like a host or domain name`);
  };
  visit(fixture, '$', null, '');
  return leaks;
}

function isInterface(record: Record<string, unknown>): boolean {
  return 'macAddress' in record && 'enabled' in record;
}

// tags and prefix roles keep their slug, which the renderer matches on, and use it as their name
function isSlugged(record: Record<string, unknown>): boolean {
  return typeof record['slug'] === 'string' && record['name'] === record['slug'];
}

function isAllowedIpv4(address: string): boolean {
  if (RENDERER_CONSTANT_IPV4.includes(address)) return true;
  return [FAKE_PUBLIC_IPV4, ...PRIVATE_IPV4].some((cidr) => inCidr(address, cidr));
}

function inCidr(address: string, cidr: string): boolean {
  const [network, bits] = cidr.split('/');
  const mask = Number(bits) === 0 ? 0 : (~0 << (32 - Number(bits))) >>> 0;
  return (toInt(address) & mask) >>> 0 === (toInt(network ?? '') & mask) >>> 0;
}

function toInt(address: string): number {
  return address.split('.').reduce((acc, octet) => acc * 256 + Number(octet), 0);
}
