import type { ResolvedBrand } from '@hydrahost/plugins-config/brand';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { BRAND_ICONS } from './brand-icons';

// A copy of hydraOsBrand.name, pinned by brand-plugin.spec.ts: the vite config cannot import React components.
export const DEFAULT_BRAND_NAME = 'Hydra OS';
const MANIFEST_FILE = 'site.webmanifest';
const BRAND_MODULE_ID = 'virtual:brand';
const RESOLVED_BRAND_MODULE_ID = `\0${BRAND_MODULE_ID}`;
// vitest.config.ts aliases virtual:brand to the same file.
const DEFAULT_BRAND_MODULE = fileURLToPath(new URL('./brand-default.ts', import.meta.url));

type AssetResponse = { setHeader(name: string, value: string): void; end(body: string | Buffer): void };

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function brandModuleId(brand: ResolvedBrand | null): string {
  return brand === null ? DEFAULT_BRAND_MODULE : RESOLVED_BRAND_MODULE_ID;
}

export function brandModuleSource(brand: ResolvedBrand): string {
  return `export { default } from ${JSON.stringify(brand.entryPath)};\nexport const brandName = ${JSON.stringify(brand.name)};`;
}

export function brandHtml(html: string, brandName: string): string {
  return html.replace('%BRAND_NAME%', escapeHtml(brandName));
}

export function brandManifest(manifestJson: string, brandName: string): string {
  const manifest: Record<string, unknown> = JSON.parse(manifestJson);
  manifest.name = brandName;
  manifest.short_name = brandName;
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

export function readBrandIcons(iconsDir: string | undefined): Map<string, Buffer> {
  if (iconsDir === undefined) return new Map();
  return new Map(BRAND_ICONS.map((name) => [`/${name}`, fs.readFileSync(path.join(iconsDir, name))]));
}

export function brandAssetMiddleware(brandName: string, icons: Map<string, Buffer>, manifestPath: string) {
  return (req: { url?: string }, res: AssetResponse, next: () => void): void => {
    const pathname = req.url?.split('?')[0] ?? '';
    if (pathname === `/${MANIFEST_FILE}`) {
      res.setHeader('Content-Type', 'application/manifest+json');
      res.end(brandManifest(fs.readFileSync(manifestPath, 'utf-8'), brandName));
      return;
    }
    const icon = icons.get(pathname);
    if (icon === undefined) return next();
    res.setHeader('Content-Type', pathname.endsWith('.ico') ? 'image/x-icon' : 'image/png');
    res.end(icon);
  };
}

export function writeBrandAssets(outDir: string, brandName: string, icons: Map<string, Buffer>): void {
  const manifest = path.join(outDir, MANIFEST_FILE);
  if (fs.existsSync(manifest)) fs.writeFileSync(manifest, brandManifest(fs.readFileSync(manifest, 'utf-8'), brandName));
  for (const [urlPath, icon] of icons) fs.writeFileSync(path.join(outDir, urlPath), icon);
}

export function brandPlugin(brand: ResolvedBrand | null): Plugin {
  const brandName = brand?.name ?? DEFAULT_BRAND_NAME;
  const icons = readBrandIcons(brand?.iconsDir);
  let manifestPath = '';
  let buildOutDir: string | undefined;
  return {
    name: 'brand',
    configResolved(config) {
      manifestPath = path.join(config.publicDir, MANIFEST_FILE);
      if (config.command === 'build') buildOutDir = path.resolve(config.root, config.build.outDir);
      if (config.env.VITE_BRAND_NAME) {
        config.logger.warn('VITE_BRAND_NAME no longer brands the web UI; install and enable a brand plugin instead.');
      }
    },
    resolveId(id) {
      return id === BRAND_MODULE_ID ? brandModuleId(brand) : undefined;
    },
    load(id) {
      return id === RESOLVED_BRAND_MODULE_ID && brand !== null ? brandModuleSource(brand) : undefined;
    },
    transformIndexHtml(html) {
      return brandHtml(html, brandName);
    },
    configureServer(server) {
      server.middlewares.use(brandAssetMiddleware(brandName, icons, manifestPath));
    },
    closeBundle() {
      if (buildOutDir !== undefined) writeBrandAssets(buildOutDir, brandName, icons);
    },
  };
}
