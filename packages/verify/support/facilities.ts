import type { App, Locator, Screen } from 'e2e';
import { credentials } from 'e2e';
import pg from 'pg';
import { z } from 'zod';
import {
  type AuthApi,
  OWNER_EMAIL,
  OWNER_PASSWORD,
  requestFailed,
  signIn,
  signInApi,
  SUPPLY_EMAIL,
  SUPPLY_PASSWORD,
} from './auth.js';
import {
  expectActiveOrganization,
  expectAppShell,
  page,
  parseResponse,
  setActiveOrganization,
} from './organizations.js';

export const OPERATOR_ORGANIZATION_ID = '00000000-0000-0000-0000-000000000000';

const DATABASE_URL = process.env.VERIFY_DATABASE_URL ?? 'postgresql://brokkr@127.0.0.1:5432/brokkr';
const HALF_SIDE = 0.05;

const RegionBody = z.object({ id: z.string(), name: z.string(), slug: z.string(), zoneCount: z.number() });
const FacilityBody = z.object({
  id: z.string(),
  name: z.string(),
  colocationCount: z.number(),
  contactCount: z.number(),
});
const ColocationBody = z.object({
  id: z.string(),
  name: z.string(),
  notes: z.string().nullable(),
  zoneCount: z.number(),
  contactCount: z.number(),
});
const NamedBody = z.object({ id: z.string(), name: z.string() });
const HostContextBody = z.object({ isInstanceOperator: z.boolean() });

export type Region = z.infer<typeof RegionBody>;
export type Facility = z.infer<typeof FacilityBody>;
export type Colocation = z.infer<typeof ColocationBody>;
export type Zone = z.infer<typeof NamedBody>;

export interface Point {
  lat: number;
  lng: number;
}

export interface Locations {
  api: AuthApi;
  name(kind: string): string;
  createRegion(kind: string, centre: Point): Promise<Region>;
  createZone(kind: string, at: Point): Promise<Zone>;
  createFacility(kind: string): Promise<Facility>;
  createColocation(facility: Facility, kind: string): Promise<Colocation>;
  attachZone(facility: Facility, colocation: Colocation, zone: Zone, confirmMove?: boolean): Promise<number>;
  addContact(parent: { facilityId: string } | { colocationId: string }, name: string): Promise<void>;
}

export async function operatorApi(): Promise<AuthApi> {
  const signedIn = await signInApi({ email: OWNER_EMAIL, password: OWNER_PASSWORD });
  if (signedIn.status !== 200) throw requestFailed('operator sign-in', signedIn);
  await setActiveOrganization(signedIn.api, OPERATOR_ORGANIZATION_ID);
  await expectOperator(signedIn.api, true);
  return signedIn.api;
}

export async function supplyApi(): Promise<AuthApi> {
  const signedIn = await signInApi({ email: SUPPLY_EMAIL, password: SUPPLY_PASSWORD });
  if (signedIn.status !== 200) throw requestFailed('supply sign-in', signedIn);
  await expectOperator(signedIn.api, false);
  return signedIn.api;
}

export async function expectOperator(api: AuthApi, operator: boolean): Promise<void> {
  const context = parseResponse(
    await api.request('GET', '/api/v1/plugins/host-context'),
    200,
    HostContextBody,
    'reading the instance-operator flag',
  );
  if (context.isInstanceOperator !== operator) {
    throw new Error(`expected the active organization ${operator ? 'to be' : 'not to be'} the instance operator`);
  }
}

export async function signInAsOperator(app: App, screen: Screen): Promise<void> {
  await operatorApi();
  const owner = credentials.user('owner');
  await signIn(app, screen, owner.username, owner.password);
  await expectAppShell(screen);
}

export async function signInAsSupplier(app: App, screen: Screen): Promise<void> {
  const supplier = credentials.user('supplier');
  await signIn(app, screen, supplier.username, supplier.password);
  await expectActiveOrganization(screen, 'Supply Org');
}

export function randomPoint(): Point {
  return { lat: round(-40 + Math.random() * 4), lng: round(-20 + Math.random() * 6) };
}

export function northOf(point: Point): Point {
  return { lat: round(point.lat + HALF_SIDE * 4), lng: point.lng };
}

export function regionBody(name: string, centre: Point) {
  const { lat, lng } = centre;
  const ring = [
    [lng - HALF_SIDE, lat - HALF_SIDE],
    [lng + HALF_SIDE, lat - HALF_SIDE],
    [lng + HALF_SIDE, lat + HALF_SIDE],
    [lng - HALF_SIDE, lat + HALF_SIDE],
    [lng - HALF_SIDE, lat - HALF_SIDE],
  ];
  return {
    name,
    centroidLat: lat,
    centroidLng: lng,
    priority: 1,
    boundary: { type: 'MultiPolygon', coordinates: [[ring]] },
  };
}

export async function listRegions(api: AuthApi, search?: string): Promise<Region[]> {
  const query = search === undefined ? '' : `&search=${encodeURIComponent(search)}`;
  const response = await api.request('GET', `/api/v1/regions?pageSize=100${query}`);
  return parseResponse(response, 200, page(RegionBody), 'listing regions').data;
}

export async function listFacilities(api: AuthApi, search: string): Promise<Facility[]> {
  const response = await api.request('GET', `/api/v1/facilities?pageSize=100&search=${encodeURIComponent(search)}`);
  return parseResponse(response, 200, page(FacilityBody), 'listing facilities').data;
}

export async function listColocations(api: AuthApi, facility: Facility): Promise<Colocation[]> {
  const response = await api.request('GET', `/api/v1/facilities/${facility.id}/colocations?pageSize=100`);
  return parseResponse(response, 200, page(ColocationBody), 'listing colocations').data;
}

export async function colocationZoneNames(api: AuthApi, facility: Facility, colocation: Colocation): Promise<string[]> {
  const response = await api.request('GET', `${colocationPath(facility, colocation)}/zones?pageSize=100`);
  return parseResponse(response, 200, page(NamedBody), 'listing colocation zones').data.map((zone) => zone.name);
}

export function regionPath(region: Region): string {
  return `/api/v1/regions/${region.id}`;
}

export function facilityPath(facility: Facility): string {
  return `/api/v1/facilities/${facility.id}`;
}

export function colocationPath(facility: Facility, colocation: Colocation): string {
  return `${facilityPath(facility)}/colocations/${colocation.id}`;
}

export function regionPage(region: Region): string {
  return `/dcim/regions/${region.id}`;
}

export function facilityPage(facility: Facility): string {
  return `/dcim/facilities/${facility.id}`;
}

export function colocationPage(facility: Facility, colocation: Colocation): string {
  return `${facilityPage(facility)}/colocations/${colocation.id}`;
}

export function toast(screen: Screen, text: string | RegExp): Locator {
  return screen.getByText(text).first();
}

export async function withLocations(label: string, run: (locations: Locations) => Promise<void>): Promise<void> {
  const api = await operatorApi();
  const token = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const name = (kind: string): string => `Verify ${label} ${kind} ${token}`;
  const zoneIds: string[] = [];
  const locations: Locations = {
    api,
    name,
    async createRegion(kind, centre) {
      const response = await api.request('POST', '/api/v1/regions', regionBody(name(kind), centre));
      return parseResponse(response, 201, RegionBody, 'region creation');
    },
    async createZone(kind, at) {
      const response = await api.request('POST', '/api/v1/zones', zoneBody(name(kind), at));
      const zone = parseResponse(response, 201, NamedBody, 'zone creation');
      zoneIds.push(zone.id);
      return zone;
    },
    async createFacility(kind) {
      const response = await api.request('POST', '/api/v1/facilities', { name: name(kind) });
      return parseResponse(response, 201, FacilityBody, 'facility creation');
    },
    async createColocation(facility, kind) {
      const response = await api.request('POST', `${facilityPath(facility)}/colocations`, { name: name(kind) });
      return parseResponse(response, 201, ColocationBody, 'colocation creation');
    },
    async attachZone(facility, colocation, zone, confirmMove) {
      const response = await api.request('POST', `${colocationPath(facility, colocation)}/zones`, {
        zoneId: zone.id,
        ...(confirmMove ? { confirmMove } : {}),
      });
      return response.status;
    },
    async addContact(parent, contactName) {
      const facilityId = 'facilityId' in parent ? parent.facilityId : null;
      const colocationId = 'colocationId' in parent ? parent.colocationId : null;
      await query(
        `INSERT INTO "Contact" (id, name, title, email, "updatedAt", "facilityId", "colocationId")
         VALUES (gen_random_uuid()::text, $1, 'Site manager', $2, now(), $3, $4)`,
        [contactName, `verify-contact-${token}@brokkr.local`, facilityId, colocationId],
      );
    },
  };
  let failure: unknown = null;
  try {
    await run(locations);
  } catch (error) {
    failure = error;
  }
  const cleanupFailures = await removeLocations(api, token, zoneIds);
  if (failure !== null && cleanupFailures.length > 0) {
    throw new AggregateError([failure, ...cleanupFailures], 'the test failed and the cleanup failed too');
  }
  if (failure !== null) throw failure;
  if (cleanupFailures.length > 0) throw new AggregateError(cleanupFailures, 'the location cleanup failed');
}

async function removeLocations(api: AuthApi, token: string, zoneIds: string[]): Promise<unknown[]> {
  const failures: unknown[] = [];
  const attempt = async (action: string, call: () => Promise<{ status: number; body: unknown }>, ok: number) => {
    try {
      const response = await call();
      if (response.status !== ok && response.status !== 404) failures.push(requestFailed(action, response));
    } catch (error) {
      failures.push(error);
    }
  };
  for (const id of zoneIds)
    await attempt(`deleting zone ${id}`, () => api.request('DELETE', `/api/v1/zones/${id}`), 204);
  try {
    await query(
      `DELETE FROM "Contact" WHERE "facilityId" IN (SELECT id FROM "Facility" WHERE name ILIKE $1)
          OR "colocationId" IN (SELECT c.id FROM "Colocation" c JOIN "Facility" f ON f.id = c."facilityId" WHERE f.name ILIKE $1)`,
      [`%${token}%`],
    );
    for (const facility of await listFacilities(api, token)) {
      for (const colocation of await listColocations(api, facility)) {
        await attempt(
          `deleting colocation ${colocation.name}`,
          () => api.request('DELETE', colocationPath(facility, colocation), {}),
          204,
        );
      }
      await attempt(`deleting facility ${facility.name}`, () => api.request('DELETE', facilityPath(facility), {}), 204);
    }
    for (const region of await listRegions(api, token)) {
      await attempt(`deleting region ${region.name}`, () => api.request('DELETE', regionPath(region), {}), 204);
    }
  } catch (error) {
    failures.push(error);
  }
  return failures;
}

function zoneBody(name: string, at: Point) {
  return {
    name,
    primaryAddress: {
      addressLineOne: '1 Verify Way',
      city: 'Edinburgh of the Seven Seas',
      countryCode: 'SH',
      latitude: at.lat,
      longitude: at.lng,
      timezone: 'Atlantic/St_Helena',
    },
    contacts: [
      {
        name: 'Verify Contact',
        title: 'Site manager',
        email: 'verify-zone-contact@brokkr.local',
        phone: '+12125551234',
        contactType: 'Main',
        isShippingContact: false,
      },
    ],
  };
}

async function query(text: string, values: unknown[]): Promise<pg.QueryResult> {
  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();
  try {
    return await client.query(text, values);
  } finally {
    await client.end();
  }
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
