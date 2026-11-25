// proves the boot checks DOC1-DOC8 on plugin documents and the middleware that sets their headers and rewrites to the file.
// the serving cases boot a bare Nest app whose last middleware answers with the url it received.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PluginCspContribution } from '@hydrahost/plugin-sdk';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { Request, Response } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applyPluginDocuments,
  collectPluginDocuments,
  PluginDocumentError,
  type PluginDocumentEntry,
  type ServedPluginDocument,
} from '../plugin-documents';

const terminal: PluginDocumentEntry = {
  enabled: true,
  plugin: {
    id: 'term',
    documents: [
      {
        paths: ['/term', '/term/', '/term.html'],
        file: '/term.html',
        headers: { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'credentialless' },
        csp: { scriptSrc: ['https://runtime.example'] },
      },
    ],
  },
};

const TERM_GRANTS: ReadonlyMap<string, { csp: PluginCspContribution }> = new Map([
  ['term', { csp: { scriptSrc: ['https://runtime.example'] } }],
]);

function withDocuments(id: string, documents: unknown): PluginDocumentEntry {
  return { enabled: true, plugin: { id, documents } };
}

function problemsOf(entries: readonly PluginDocumentEntry[], webDistDir?: string): readonly string[] {
  try {
    collectPluginDocuments(entries, { webDistDir, capabilities: new Map() });
    return [];
  } catch (error) {
    if (error instanceof PluginDocumentError) return error.problems;
    throw error;
  }
}

async function serve(documents: readonly ServedPluginDocument[], path: string) {
  const moduleRef = await Test.createTestingModule({}).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
  applyPluginDocuments(app, documents);
  app.use((req: Request, res: Response) => {
    res.status(200).send(req.url);
  });
  await app.listen(0, '127.0.0.1');
  try {
    return await request(app.getHttpServer()).get(path);
  } finally {
    await app.close();
  }
}

describe('collectPluginDocuments', () => {
  let webDist: string;

  beforeAll(() => {
    webDist = mkdtempSync(join(tmpdir(), 'plugin-documents-'));
  });

  afterAll(() => {
    rmSync(webDist, { recursive: true, force: true });
  });

  it('returns the claimed paths, headers and csp of an enabled document', () => {
    expect(collectPluginDocuments([terminal], { capabilities: TERM_GRANTS })).toEqual([
      {
        pluginId: 'term',
        paths: new Set(['/term', '/term/', '/term.html']),
        file: '/term.html',
        headers: [
          ['Cross-Origin-Opener-Policy', 'same-origin'],
          ['Cross-Origin-Embedder-Policy', 'credentialless'],
        ],
        csp: { scriptSrc: ['https://runtime.example'] },
      },
    ]);
  });

  it('drops an ungranted source from a served document', () => {
    const wasm = withDocuments('term', [
      { paths: ['/term'], csp: { scriptSrc: ['https://runtime.example', "'wasm-unsafe-eval'"], workerSrc: ['blob:'] } },
    ]);
    expect(collectPluginDocuments([wasm], { capabilities: TERM_GRANTS }).map((document) => document.csp)).toEqual([
      { scriptSrc: ['https://runtime.example'], workerSrc: [] },
    ]);
  });

  it('skips the documents of a disabled plugin', () => {
    expect(collectPluginDocuments([{ ...terminal, enabled: false }], { capabilities: TERM_GRANTS })).toEqual([]);
  });

  it('refuses a document path outside the plugin namespace', () => {
    expect(problemsOf([withDocuments('term', [{ paths: ['/other', '/term/../api', '/terminal'] }])])).toEqual([
      'plugin term declares document path "/other": a document path is /term, /term/, or starts with /term/ or /term.',
      'plugin term declares document path "/term/../api": a document path is /term, /term/, or starts with /term/ or /term.',
      'plugin term declares document path "/terminal": a document path is /term, /term/, or starts with /term/ or /term.',
    ]);
  });

  it('refuses a document path whose first segment the hub keeps', () => {
    expect(
      problemsOf([
        withDocuments('api', [{ paths: ['/api/v1/me'] }]),
        withDocuments('assets', [{ paths: ['/assets/app.js'] }]),
        withDocuments('plugins', [{ paths: ['/plugins'] }]),
      ]),
    ).toEqual([
      'plugin api declares document path "/api/v1/me", which the hub keeps for itself',
      'plugin assets declares document path "/assets/app.js", which the hub keeps for itself',
      'plugin plugins declares document path "/plugins", which the hub keeps for itself',
    ]);
  });

  it('refuses a document file that is not an html file', () => {
    expect(problemsOf([withDocuments('term', [{ paths: ['/term'], file: '/term/index.htm' }])])).toEqual([
      'plugin term declares document file "/term/index.htm": a document file is an .html file of the web bundle',
    ]);
  });

  it('refuses a path that two claims share', () => {
    expect(
      problemsOf([
        withDocuments('term', [
          { paths: ['/term', '/term'] },
          { paths: ['/term/'], file: '/term.html' },
          { paths: ['/term/x'], file: '/term.html' },
        ]),
      ]),
    ).toEqual(['plugin term claims document path "/term" twice', 'plugin term claims document path "/term.html" twice']);
  });

  it('refuses a header outside the allowlist', () => {
    expect(problemsOf([withDocuments('term', [{ paths: ['/term'], headers: { 'X-Frame-Options': 'DENY' } }])])).toEqual([
      'plugin term sets header "X-Frame-Options" on a document: a document can set Cross-Origin-Embedder-Policy and Cross-Origin-Opener-Policy only',
    ]);
  });

  it('refuses a header value outside its set', () => {
    expect(
      problemsOf([
        withDocuments('term', [
          {
            paths: ['/term'],
            headers: { 'Cross-Origin-Opener-Policy': 'unsafe-none', 'Cross-Origin-Embedder-Policy': 'unsafe-none' },
          },
        ]),
      ]),
    ).toEqual([
      'plugin term sets Cross-Origin-Opener-Policy: unsafe-none: the allowed values are same-origin',
      'plugin term sets Cross-Origin-Embedder-Policy: unsafe-none: the allowed values are credentialless, require-corp',
    ]);
  });

  it('refuses a csp source that is not one token and an unknown directive, in csp and in a document csp', () => {
    expect(
      problemsOf([
        {
          enabled: true,
          plugin: { id: 'tracker', csp: { scriptSrc: ['https://a.example; script-src *', ''], frameAncestors: ['*'] } },
        },
        withDocuments('term', [{ paths: ['/term'], csp: { imgSrc: ['a,b'] } }]),
      ]),
    ).toEqual([
      'plugin tracker adds CSP source "https://a.example; script-src *" to scriptSrc: a source is one token with no space, ";" or ","',
      'plugin tracker adds CSP source "" to scriptSrc: a source is one token with no space, ";" or ","',
      'plugin tracker sets an unknown CSP directive "frameAncestors"',
      'plugin term adds CSP source "a,b" to imgSrc: a source is one token with no space, ";" or ","',
    ]);
  });

  it('refuses a csp directive that is not a list of sources, in csp and in a document csp', () => {
    expect(
      problemsOf([
        { enabled: true, plugin: { id: 'tracker', csp: { scriptSrc: 'https://*.cdn.example' } } },
        withDocuments('term', [{ paths: ['/term'], csp: { imgSrc: 'https://img.example' } }]),
      ]),
    ).toEqual([
      'plugin tracker sets csp to a value that does not match PluginCspContribution',
      'plugin term sets csp to a value that does not match PluginCspContribution',
    ]);
  });

  it('refuses a staffCsp that does not match PluginCspContribution', () => {
    expect(
      problemsOf([
        { enabled: true, plugin: { id: 'ops', staffCsp: { scriptSrc: 'https://x.example' } } },
        { enabled: true, plugin: { id: 'tracker', csp: { scriptSrc: 'https://x.example' } } },
      ]),
    ).toEqual([
      'plugin ops sets staffCsp to a value that does not match PluginCspContribution',
      'plugin tracker sets csp to a value that does not match PluginCspContribution',
    ]);
    expect(problemsOf([{ enabled: true, plugin: { id: 'ops', staffCsp: 'https://x.example' } }])).toEqual([
      'plugin ops sets staffCsp to a value that does not match PluginCspContribution',
    ]);
  });

  it('refuses an unknown directive and a malformed source in staffCsp', () => {
    expect(
      problemsOf([
        { enabled: true, plugin: { id: 'ops', staffCsp: { frameAncestors: ['*'], imgSrc: ['a b'] } } },
      ]),
    ).toEqual([
      'plugin ops sets an unknown CSP directive "frameAncestors"',
      'plugin ops adds CSP source "a b" to imgSrc: a source is one token with no space, ";" or ","',
    ]);
  });

  it('checks no staffCsp of a disabled plugin', () => {
    expect(problemsOf([{ enabled: false, plugin: { id: 'ops', staffCsp: { scriptSrc: 'https://x.example' } } }])).toEqual(
      [],
    );
  });

  it('accepts an undefined csp directive and an undefined header, which the optional SDK types allow', () => {
    expect(
      problemsOf([
        { enabled: true, plugin: { id: 'tracker', csp: { scriptSrc: undefined, imgSrc: ['https://img.example'] } } },
        withDocuments('term', [
          { paths: ['/term'], headers: { 'Cross-Origin-Embedder-Policy': undefined }, csp: { frameSrc: undefined } },
        ]),
      ]),
    ).toEqual([]);
  });

  it('refuses a document file that the web bundle does not hold', () => {
    expect(problemsOf([terminal], webDist)).toEqual([
      'plugin term declares document file "/term.html", and the web bundle has no such file',
    ]);
  });

  it('accepts a document file that the web bundle holds', () => {
    writeFileSync(join(webDist, 'term.html'), '<!doctype html>');
    expect(problemsOf([terminal], webDist)).toEqual([]);
  });

  it('refuses a documents list and a csp of the wrong shape', () => {
    expect(problemsOf([{ enabled: true, plugin: { id: 'term', csp: 'nope', documents: [{ paths: '/term' }] } }])).toEqual(
      [
        'plugin term sets csp to a value that does not match PluginCspContribution',
        'plugin term declares documents that do not match PluginDocument[]',
      ],
    );
  });

  it('throws one error that lists every problem', () => {
    expect(() =>
      collectPluginDocuments(
        [withDocuments('a', [{ paths: ['/b'] }]), withDocuments('c', [{ paths: ['/c.htm'], file: '/c.htm' }])],
        { capabilities: new Map() },
      ),
    ).toThrow(
      'plugin documents failed the boot checks:\n' +
        '- plugin a declares document path "/b": a document path is /a, /a/, or starts with /a/ or /a.\n' +
        '- plugin c declares document file "/c.htm": a document file is an .html file of the web bundle',
    );
  });
});

describe('applyPluginDocuments', () => {
  const documents = collectPluginDocuments([terminal], { capabilities: TERM_GRANTS });

  it('sets the declared headers on /term and rewrites it to the file with its query', async () => {
    const response = await serve(documents, '/term?tab=1');
    expect(response.text).toBe('/term.html?tab=1');
    expect(response.headers['cross-origin-embedder-policy']).toBe('credentialless');
    expect(response.headers['cross-origin-opener-policy']).toBe('same-origin');
  });

  it('sets the declared headers on the file path and keeps its url', async () => {
    const response = await serve(documents, '/term.html');
    expect(response.text).toBe('/term.html');
    expect(response.headers['cross-origin-embedder-policy']).toBe('credentialless');
  });

  it('leaves an unclaimed path without headers or a rewrite', async () => {
    const response = await serve(documents, '/servers');
    expect(response.text).toBe('/servers');
    expect(response.headers['cross-origin-embedder-policy']).toBeUndefined();
  });
});
