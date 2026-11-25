import type { PluginRedisClient } from '@hydrahost/plugin-sdk';
import { vi } from 'vitest';

import { type HydraConnectConfig } from '../../schemas';
import type { InstanceRow, InstanceStore, UpdateNotice } from '../instance.repository';

export const BASE_URL = 'https://hydra-connect.example.test';
export const INSTANCE_ID = 'bi_01h455vb4pex5vsknk084sn02q';
export const API_KEY = 'hck_supersecretinstancekey';

export function configWith(overrides: Partial<HydraConnectConfig> = {}): HydraConnectConfig {
  return { url: BASE_URL, enabled: true, ...overrides };
}

export function instanceRow(overrides: Partial<InstanceRow> = {}): InstanceRow {
  return {
    instanceId: INSTANCE_ID,
    apiKey: API_KEY,
    registeredAt: new Date(),
    updateNoticeAt: null,
    updateNoticeUrl: null,
    updateNoticeVersion: null,
    lastHeartbeatAt: null,
    lastEventSentAt: null,
    ...overrides,
  };
}

export function fakeInstances(initial: InstanceRow | null = null) {
  const state = { row: initial, notice: null as UpdateNotice | null };
  const repo = {
    state,
    find: vi.fn(async () => state.row),
    insert: vi.fn(async (instanceId: string, apiKey: string) => {
      if (state.row) return null;
      state.row = instanceRow({ instanceId, apiKey });
      return state.row;
    }),
    deleteIfInstance: vi.fn(async (instanceId: string) => {
      if (state.row?.instanceId === instanceId) state.row = null;
    }),
    recordHeartbeat: vi.fn(async () => {
      if (state.row) state.row = { ...state.row, lastHeartbeatAt: new Date() };
    }),
    recordEventsSent: vi.fn(async () => {
      if (state.row) state.row = { ...state.row, lastEventSentAt: new Date() };
    }),
    recordUpdateNotice: vi.fn(async (notice: UpdateNotice) => {
      state.notice = notice;
      if (state.row) {
        state.row = {
          ...state.row,
          updateNoticeVersion: notice.version,
          updateNoticeUrl: notice.url,
          updateNoticeAt: notice.at,
        };
      }
    }),
  };
  return repo satisfies InstanceStore;
}

export function fakeRedis(store = new Map<string, string>()): PluginRedisClient & { store: Map<string, string> } {
  return {
    store,
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    set: vi.fn(async (key: string, value: string) => {
      store.set(key, value);
    }),
    setIfAbsent: vi.fn(async (key: string, value: string) => {
      if (store.has(key)) return false;
      store.set(key, value);
      return true;
    }),
    del: vi.fn(async (key: string) => {
      store.delete(key);
    }),
    extendIfValue: vi.fn(async (key: string, value: string) => store.get(key) === value),
    deleteIfValue: vi.fn(async (key: string, value: string) => {
      if (store.get(key) !== value) return false;
      store.delete(key);
      return true;
    }),
    expire: vi.fn(async (key: string) => store.has(key)),
  };
}

export type Route = { status: number; body?: unknown } | Error | 'hang';

export function stubHydraConnect(routes: Record<string, Route[]>) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname;
    const next = routes[path]?.shift();
    if (!next) throw new Error(`unexpected request to ${path}`);
    if (next instanceof Error) throw next;
    if (next === 'hang') {
      return new Promise<Response>((_, reject) =>
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))),
      );
    }
    return new Response(next.body === undefined ? null : JSON.stringify(next.body), { status: next.status });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

export type FetchMock = ReturnType<typeof stubHydraConnect>;

export function requestsTo(fetchMock: FetchMock, path: string) {
  return fetchMock.mock.calls.filter(([url]) => new URL(url).pathname === path);
}
