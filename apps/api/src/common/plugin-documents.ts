import {
  PLUGIN_CSP_DIRECTIVES,
  type PluginCspContribution,
  type PluginCspDirective,
  type PluginDocumentHeaders,
} from '@hydrahost/plugin-sdk';
import type { PluginCapabilities } from '@hydrahost/plugins-config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { isRecord } from '@repo/utils';
import type { NextFunction, Request, Response } from 'express';
import { existsSync } from 'node:fs';
import { join, posix } from 'node:path';

export interface PluginDocumentEntry {
  enabled: boolean;
  // unknown on purpose: discovery checks only id and version, so these fields reach the hub unchecked.
  plugin: { id: string; csp?: unknown; documents?: unknown; staffCsp?: unknown };
}

export interface PluginDocumentsOptions {
  webDistDir?: string;
  capabilities: GrantedCspMap;
}

export interface ServedPluginDocument {
  pluginId: string;
  paths: ReadonlySet<string>;
  file?: string;
  headers: ReadonlyArray<readonly [string, string]>;
  csp: PluginCspContribution;
}

export class PluginDocumentError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`plugin documents failed the boot checks:\n- ${problems.join('\n- ')}`);
    this.name = 'PluginDocumentError';
  }
}

interface DeclaredDocument {
  paths: readonly unknown[];
  file?: string;
  headers?: Record<string, unknown>;
  csp?: unknown;
}

const RESERVED_FIRST_SEGMENTS: ReadonlySet<string> = new Set(['api', 'assets', 'plugins']);

const DOCUMENT_HEADER_VALUES = {
  'Cross-Origin-Embedder-Policy': ['credentialless', 'require-corp'],
  'Cross-Origin-Opener-Policy': ['same-origin'],
} as const satisfies { [K in keyof Required<PluginDocumentHeaders>]: readonly NonNullable<PluginDocumentHeaders[K]>[] };

type UnlistedHeaderValue = {
  [K in keyof typeof DOCUMENT_HEADER_VALUES]: Exclude<
    NonNullable<PluginDocumentHeaders[K]>,
    (typeof DOCUMENT_HEADER_VALUES)[K][number]
  >;
}[keyof typeof DOCUMENT_HEADER_VALUES];

// a value that the SDK header type gains fails this line until the hub lists it
const everyHeaderValueListed: [UnlistedHeaderValue] extends [never] ? true : never = true;
void everyHeaderValueListed;

const ALLOWED_HEADER_VALUES: ReadonlyMap<string, readonly string[]> = new Map(Object.entries(DOCUMENT_HEADER_VALUES));

const CSP_DIRECTIVES: ReadonlySet<string> = new Set(PLUGIN_CSP_DIRECTIVES);

const CSP_SOURCE = /^[^\s;,]+$/;

function isCspDirective(key: string): key is PluginCspDirective {
  return CSP_DIRECTIVES.has(key);
}

function inNamespace(pluginId: string, location: string): boolean {
  if (posix.normalize(location) !== location) return false;
  const root = `/${pluginId}`;
  return location === root || location.startsWith(`${root}/`) || location.startsWith(`${root}.`);
}

function declaredDocuments(value: unknown): DeclaredDocument[] | undefined {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return undefined;
  const documents: DeclaredDocument[] = [];
  for (const item of value) {
    if (!isRecord(item)) return undefined;
    const paths: unknown = item.paths;
    const file: unknown = item.file;
    const headers: unknown = item.headers;
    if (!Array.isArray(paths)) return undefined;
    if (file !== undefined && typeof file !== 'string') return undefined;
    if (headers !== undefined && !isRecord(headers)) return undefined;
    documents.push({
      paths,
      file: typeof file === 'string' ? file : undefined,
      headers: isRecord(headers) ? headers : undefined,
      csp: item.csp,
    });
  }
  return documents;
}

function checkCsp(
  problems: string[],
  pluginId: string,
  value: unknown,
  field: 'csp' | 'staffCsp' = 'csp',
): PluginCspContribution {
  const csp: PluginCspContribution = {};
  if (value === undefined) return csp;
  if (!isRecord(value)) {
    problems.push(`plugin ${pluginId} sets ${field} to a value that does not match PluginCspContribution`);
    return csp;
  }
  for (const [key, sources] of Object.entries(value)) {
    if (!isCspDirective(key)) {
      problems.push(`plugin ${pluginId} sets an unknown CSP directive "${key}"`);
      continue;
    }
    if (sources === undefined) continue;
    if (!Array.isArray(sources)) {
      problems.push(`plugin ${pluginId} sets ${field} to a value that does not match PluginCspContribution`);
      continue;
    }
    const accepted: string[] = [];
    for (const source of sources) {
      if (typeof source === 'string' && CSP_SOURCE.test(source)) {
        accepted.push(source);
      } else {
        problems.push(
          `plugin ${pluginId} adds CSP source "${String(source)}" to ${key}: a source is one token with no space, ";" or ","`,
        );
      }
    }
    csp[key] = accepted;
  }
  return csp;
}

/** The granted csp sources per plugin id, manifest and document sources together. */
export type GrantedCspMap = ReadonlyMap<string, Pick<PluginCapabilities, 'csp'>>;

export function grantedSources(
  csp: PluginCspContribution,
  granted: PluginCspContribution | undefined,
): PluginCspContribution {
  const kept: PluginCspContribution = {};
  for (const directive of PLUGIN_CSP_DIRECTIVES) {
    const sources = csp[directive];
    if (sources === undefined) continue;
    const allowed = granted?.[directive] ?? [];
    kept[directive] = sources.filter((source) => allowed.includes(source));
  }
  return kept;
}

function checkLocation(problems: string[], pluginId: string, kind: 'path' | 'file', location: string): boolean {
  if (!inNamespace(pluginId, location)) {
    problems.push(
      `plugin ${pluginId} declares document ${kind} "${location}": a document path is /${pluginId}, /${pluginId}/, or starts with /${pluginId}/ or /${pluginId}.`,
    );
    return false;
  }
  if (RESERVED_FIRST_SEGMENTS.has(location.split('/')[1] ?? '')) {
    problems.push(`plugin ${pluginId} declares document ${kind} "${location}", which the hub keeps for itself`);
    return false;
  }
  return true;
}

function checkHeaders(
  problems: string[],
  pluginId: string,
  headers: Record<string, unknown> | undefined,
): Array<readonly [string, string]> {
  const accepted: Array<readonly [string, string]> = [];
  for (const [name, value] of Object.entries(headers ?? {})) {
    if (value === undefined) continue;
    const allowed = ALLOWED_HEADER_VALUES.get(name);
    if (allowed === undefined) {
      problems.push(
        `plugin ${pluginId} sets header "${name}" on a document: a document can set ${Object.keys(DOCUMENT_HEADER_VALUES).join(' and ')} only`,
      );
      continue;
    }
    const text = String(value);
    if (!allowed.includes(text)) {
      problems.push(`plugin ${pluginId} sets ${name}: ${text}: the allowed values are ${allowed.join(', ')}`);
      continue;
    }
    accepted.push([name, text]);
  }
  return accepted;
}

function checkDocument(
  problems: string[],
  pluginId: string,
  document: DeclaredDocument,
  claimed: Set<string>,
  options: PluginDocumentsOptions,
): ServedPluginDocument {
  const paths = new Set<string>();
  const claim = (location: string): void => {
    if (claimed.has(location)) problems.push(`plugin ${pluginId} claims document path "${location}" twice`);
    claimed.add(location);
    paths.add(location);
  };
  for (const path of document.paths) {
    const location = String(path);
    if (checkLocation(problems, pluginId, 'path', location)) claim(location);
  }
  const { file } = document;
  if (file !== undefined) {
    const placed = checkLocation(problems, pluginId, 'file', file);
    const html = file.endsWith('.html');
    if (!html) {
      problems.push(
        `plugin ${pluginId} declares document file "${file}": a document file is an .html file of the web bundle`,
      );
    }
    if (placed && html && options.webDistDir !== undefined && !existsSync(join(options.webDistDir, file))) {
      problems.push(`plugin ${pluginId} declares document file "${file}", and the web bundle has no such file`);
    }
    if (placed && !paths.has(file)) claim(file);
  }
  return {
    pluginId,
    paths,
    file,
    headers: checkHeaders(problems, pluginId, document.headers),
    csp: grantedSources(checkCsp(problems, pluginId, document.csp), options.capabilities.get(pluginId)?.csp),
  };
}

export function collectPluginDocuments(
  entries: readonly PluginDocumentEntry[],
  options: PluginDocumentsOptions,
): ServedPluginDocument[] {
  const problems: string[] = [];
  const served: ServedPluginDocument[] = [];
  for (const { enabled, plugin } of entries) {
    if (!enabled) continue;
    checkCsp(problems, plugin.id, plugin.csp);
    checkCsp(problems, plugin.id, plugin.staffCsp, 'staffCsp');
    const documents = declaredDocuments(plugin.documents);
    if (documents === undefined) {
      problems.push(`plugin ${plugin.id} declares documents that do not match PluginDocument[]`);
      continue;
    }
    const claimed = new Set<string>();
    for (const document of documents) served.push(checkDocument(problems, plugin.id, document, claimed, options));
  }
  if (problems.length > 0) throw new PluginDocumentError(problems);
  return served;
}

export function applyPluginDocuments(app: NestExpressApplication, documents: readonly ServedPluginDocument[]): void {
  // Global middleware on purpose: a path-mounted app.use('/webvm-terminal', ...) strips and re-prepends the prefix around the rewrite, mangling it into /webvm-terminal/webvm-terminal.html.
  app.use((req: Request, res: Response, next: NextFunction) => {
    const pathname = req.path;
    const document = documents.find(({ paths }) => paths.has(pathname));
    if (document !== undefined) {
      for (const [name, value] of document.headers) res.setHeader(name, value);
      if (document.file !== undefined && pathname !== document.file) {
        req.url = document.file + req.url.slice(pathname.length);
      }
    }
    next();
  });
}
