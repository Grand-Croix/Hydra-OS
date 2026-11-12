// proves the hub CSP gives a plugin document its own sources only, gives every other path the app policy, and skips the API docs.
// each case boots a bare Nest app with the CSP middleware alone, so every path answers 404 with the header set.
import { definePlugin, PLUGIN_CSP_DIRECTIVES, type PluginCspContribution } from '@hydrahost/plugin-sdk';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { applyContentSecurityPolicy, type ContentSecurityPolicyOptions } from '../content-security-policy';
import { API_DOCS_PATHS } from '../docs-paths';
import { collectPluginDocuments } from '../plugin-documents';

const BASE_POLICY =
  "default-src 'self'; script-src 'self'; worker-src 'self'; style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; " +
  "base-uri 'self'; form-action 'self'; upgrade-insecure-requests";

const TERMINAL_CSP: PluginCspContribution = {
  scriptSrc: ['https://runtime.terminal.example', "'wasm-unsafe-eval'"],
  workerSrc: ['blob:'],
  connectSrc: ['data:', 'wss://disks.terminal.example'],
};

const trackerManifest = definePlugin({
  id: 'csp-tracker',
  version: '0.0.0',
  csp: {
    scriptSrc: ['https://tracker.example'],
    connectSrc: ['https://api.tracker.example'],
    frameSrc: ['https://embed.tracker.example'],
  },
});

const terminalManifest = definePlugin({
  id: 'csp-terminal',
  version: '0.0.0',
  documents: [{ paths: ['/csp-terminal', '/csp-terminal/'], file: '/csp-terminal.html', csp: TERMINAL_CSP }],
});

const APP_PATHS = ['/', '/servers', '/api/v1/me'];
const TERMINAL_PATHS = ['/csp-terminal', '/csp-terminal/', '/csp-terminal.html'];
const DOCS_PATHS = [
  ...Object.values(API_DOCS_PATHS),
  `${API_DOCS_PATHS.swaggerV1}-json`,
  `${API_DOCS_PATHS.swagger}-json`,
];

function grantsOf(csp: PluginCspContribution | undefined): Array<[string, string]> {
  return PLUGIN_CSP_DIRECTIVES.flatMap((directive) =>
    (csp?.[directive] ?? []).map((source): [string, string] => [
      directive.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`),
      source,
    ]),
  );
}

const TERMINAL_GRANTS = grantsOf(TERMINAL_CSP);
const TRACKER_GRANTS = grantsOf(trackerManifest.csp);

function sourcesOf(policy: string, directive: string): string[] {
  const match = policy.split('; ').find((part) => part.split(' ')[0] === directive);
  return match ? match.split(' ').slice(1) : [];
}

function pluginsWith(terminalEnabled: boolean): ContentSecurityPolicyOptions {
  const entries = [
    { plugin: trackerManifest, enabled: true },
    { plugin: terminalManifest, enabled: terminalEnabled },
  ];
  return { entries, documents: collectPluginDocuments(entries, {}), upgradeInsecureRequests: true };
}

async function policyFor(path: string, options: ContentSecurityPolicyOptions): Promise<string | undefined> {
  const moduleRef = await Test.createTestingModule({}).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
  applyContentSecurityPolicy(app, options);
  await app.init();
  try {
    const response = await request(app.getHttpServer()).get(path);
    return response.headers['content-security-policy'];
  } finally {
    await app.close();
  }
}

describe('applyContentSecurityPolicy', () => {
  it('reads a non-empty grant list from the terminal document csp', () => {
    expect(TERMINAL_GRANTS.length).toBeGreaterThan(0);
  });

  it('pins the public API docs URLs', () => {
    expect(API_DOCS_PATHS).toEqual({
      swaggerV1: '/api/v1/swagger',
      swagger: '/api/swagger',
      redocV1: '/api/v1/redoc',
      redoc: '/api/redoc',
    });
  });

  it('sends the base policy when no plugin adds a source', async () => {
    expect(await policyFor('/', { entries: [], documents: [], upgradeInsecureRequests: true })).toBe(BASE_POLICY);
  });

  it('drops upgrade-insecure-requests from the base policy for a plain-http origin', async () => {
    expect(await policyFor('/', { entries: [], documents: [], upgradeInsecureRequests: false })).toBe(
      BASE_POLICY.replace('; upgrade-insecure-requests', ''),
    );
  });

  it.each([...APP_PATHS, ...TERMINAL_PATHS])(
    'drops upgrade-insecure-requests on %s for a plain-http origin',
    async (path) => {
      const policy = await policyFor(path, { ...pluginsWith(true), upgradeInsecureRequests: false });
      expect(policy.split('; ')).not.toContain('upgrade-insecure-requests');
    },
  );

  it.each(APP_PATHS)('keeps the terminal grants off %s and the other plugins on it', async (path) => {
    const policy = await policyFor(path, pluginsWith(true));
    for (const [directive, source] of TERMINAL_GRANTS) {
      expect(sourcesOf(policy, directive)).not.toContain(source);
    }
    for (const [directive, source] of TRACKER_GRANTS) {
      expect(sourcesOf(policy, directive)).toContain(source);
    }
  });

  it.each(TERMINAL_PATHS)('gives %s the terminal grants and no other plugin', async (path) => {
    const policy = await policyFor(path, pluginsWith(true));
    for (const [directive, source] of TERMINAL_GRANTS) {
      expect(sourcesOf(policy, directive)).toContain(source);
    }
    for (const [directive, source] of TRACKER_GRANTS) {
      expect(sourcesOf(policy, directive)).not.toContain(source);
    }
  });

  it.each([...APP_PATHS, ...TERMINAL_PATHS])('sends the app policy on %s when the plugin is disabled', async (path) => {
    const policy = await policyFor(path, pluginsWith(false));
    for (const [directive, source] of TERMINAL_GRANTS) {
      expect(sourcesOf(policy, directive)).not.toContain(source);
    }
    for (const [directive, source] of TRACKER_GRANTS) {
      expect(sourcesOf(policy, directive)).toContain(source);
    }
  });

  it.each(DOCS_PATHS)('sends no CSP on %s', async (path) => {
    expect(await policyFor(path, pluginsWith(true))).toBeUndefined();
  });
});
