import {
  formatCspSources,
  mergePluginCsp,
  type PluginCspContribution,
  type PluginManifest,
} from '@hydrahost/plugin-sdk';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { API_DOCS_PATHS } from './docs-paths';
import type { ServedPluginDocument } from './plugin-documents';

// the API docs pages load ReDoc from jsdelivr and fonts from Google Fonts, so they get no CSP.
const API_DOCS_PREFIXES = Object.values(API_DOCS_PATHS);

export interface PluginCspEntry {
  enabled: boolean;
  plugin: Pick<PluginManifest, 'id' | 'csp'>;
}

export interface ContentSecurityPolicyOptions {
  entries: readonly PluginCspEntry[];
  documents: readonly ServedPluginDocument[];
  upgradeInsecureRequests: boolean;
}

function isApiDocsPath(pathname: string): boolean {
  return API_DOCS_PREFIXES.some((docsPath) => pathname.startsWith(docsPath));
}

function buildPolicy(
  contributions: readonly (PluginCspContribution | undefined)[],
  upgradeInsecureRequests: boolean,
): string {
  const csp = mergePluginCsp(contributions);
  return [
    "default-src 'self'",
    `script-src 'self'${formatCspSources(csp.scriptSrc)}`,
    `worker-src 'self'${formatCspSources(csp.workerSrc)}`,
    `style-src 'self' 'unsafe-inline'${formatCspSources(csp.styleSrc)}`,
    `img-src 'self' data: blob:${formatCspSources(csp.imgSrc)}`,
    `font-src 'self' data:${formatCspSources(csp.fontSrc)}`,
    `connect-src 'self'${formatCspSources(csp.connectSrc)}`,
    ...(csp.frameSrc.length > 0 ? [`frame-src${formatCspSources(csp.frameSrc)}`] : []),
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    ...(upgradeInsecureRequests ? ['upgrade-insecure-requests'] : []),
  ].join('; ');
}

export function applyContentSecurityPolicy(app: NestExpressApplication, options: ContentSecurityPolicyOptions): void {
  const appPolicy = buildPolicy(
    options.entries.filter((entry) => entry.enabled).map((entry) => entry.plugin.csp),
    options.upgradeInsecureRequests,
  );
  // a plugin document gets its own sources and no plugin's csp, so a grant such as wasm eval stays on its page.
  const documentPolicies = options.documents.map((document) => ({
    paths: document.paths,
    policy: buildPolicy([document.csp], options.upgradeInsecureRequests),
  }));

  app.use((req: Request, res: Response, next: NextFunction) => {
    if (!isApiDocsPath(req.path)) {
      const claimed = documentPolicies.find(({ paths }) => paths.has(req.path));
      res.setHeader('Content-Security-Policy', claimed?.policy ?? appPolicy);
    }
    next();
  });
}
