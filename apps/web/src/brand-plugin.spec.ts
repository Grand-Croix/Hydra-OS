// @vitest-environment node
// Proves the brand Vite plugin's module source, html title, manifest, dev asset routes and build writes.
import { hydraOsBrand } from '@repo/ui/lib/hydra-os-brand';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BRAND_ICONS } from './brand-icons';
import {
  brandAssetMiddleware,
  brandHtml,
  brandManifest,
  brandModuleId,
  brandModuleSource,
  DEFAULT_BRAND_NAME,
  readBrandIcons,
  writeBrandAssets,
} from './brand-plugin';

const webRoot = path.resolve(__dirname, '..');
const acme = {
  packageName: '@acme/brand',
  name: 'Acme "Cloud"',
  packageDir: '/plugins/acme',
  entryPath: '/plugins/acme/dist/brand.js',
};

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brand-plugin-'));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function writeIcons(): Map<string, Buffer> {
  for (const name of BRAND_ICONS) fs.writeFileSync(path.join(dir, name), `icon:${name}`);
  return readBrandIcons(dir);
}

function fakeResponse() {
  return {
    headers: new Map<string, string>(),
    body: '',
    setHeader(name: string, value: string) {
      this.headers.set(name, value);
    },
    end(body: string | Buffer) {
      this.body = body.toString();
    },
  };
}

describe('DEFAULT_BRAND_NAME', () => {
  it('matches the Hydra OS brand the default virtual:brand module serves', () => {
    expect(DEFAULT_BRAND_NAME).toBe(hydraOsBrand.name);
  });
});

describe('brandModuleId', () => {
  it('resolves virtual:brand to the default brand file when no brand plugin is enabled', () => {
    expect(brandModuleId(null)).toBe(path.join(__dirname, 'brand-default.ts'));
  });

  it('resolves virtual:brand to a generated module when a brand plugin is enabled', () => {
    expect(brandModuleId(acme)).toBe('\0virtual:brand');
  });

  it('gives vitest the same default brand module as the build', async () => {
    expect(await import('virtual:brand')).toBe(await import('./brand-default'));
  });
});

describe('brandModuleSource', () => {
  it('re-exports the enabled brand entry with its name as a json literal', () => {
    expect(brandModuleSource(acme)).toBe(
      'export { default } from "/plugins/acme/dist/brand.js";\nexport const brandName = "Acme \\"Cloud\\"";',
    );
  });
});

describe('brandHtml', () => {
  it('replaces the title placeholder with the html-escaped brand name', () => {
    expect(brandHtml('<title>%BRAND_NAME% — Linux Terminal</title>', 'A&B <Ops>')).toBe(
      '<title>A&amp;B &lt;Ops&gt; — Linux Terminal</title>',
    );
  });

  it.each(['index.html', 'webvm-terminal.html'])('finds the placeholder in the %s title', (file) => {
    expect(fs.readFileSync(path.join(webRoot, file), 'utf8')).toMatch(/<title>%BRAND_NAME%[^<]*<\/title>/);
  });
});

describe('brandManifest', () => {
  it('sets name and short_name and keeps the other fields', () => {
    const branded = JSON.parse(brandManifest('{"name":"x","short_name":"x","display":"standalone"}', 'Acme'));
    expect(branded).toEqual({ name: 'Acme', short_name: 'Acme', display: 'standalone' });
  });
});

describe('readBrandIcons', () => {
  it('reads nothing when the brand ships no icons folder', () => {
    expect(readBrandIcons(undefined).size).toBe(0);
  });

  it('keys every brand icon by its public url path', () => {
    expect([...writeIcons().keys()].sort()).toEqual(BRAND_ICONS.map((name) => `/${name}`).sort());
  });
});

describe('brandAssetMiddleware', () => {
  it('serves the branded manifest', () => {
    const manifestPath = path.join(dir, 'site.webmanifest');
    fs.writeFileSync(manifestPath, '{"name":"x"}');
    const res = fakeResponse();
    const next = vi.fn();
    brandAssetMiddleware('Acme', new Map(), manifestPath)({ url: '/site.webmanifest?v=2' }, res, next);
    expect(res.headers.get('Content-Type')).toBe('application/manifest+json');
    expect(JSON.parse(res.body)).toEqual({ name: 'Acme', short_name: 'Acme' });
    expect(next).not.toHaveBeenCalled();
  });

  it.each([
    ['/favicon.ico', 'image/x-icon'],
    ['/icon-192x192.png', 'image/png'],
  ])('serves the brand icon %s as %s', (url, type) => {
    const res = fakeResponse();
    brandAssetMiddleware('Acme', writeIcons(), '')({ url }, res, vi.fn());
    expect(res.headers.get('Content-Type')).toBe(type);
    expect(res.body).toBe(`icon:${url.slice(1)}`);
  });

  it('passes every other path on', () => {
    const next = vi.fn();
    brandAssetMiddleware('Acme', writeIcons(), '')({ url: '/src/main.tsx' }, fakeResponse(), next);
    expect(next).toHaveBeenCalledOnce();
  });
});

describe('writeBrandAssets', () => {
  it('brands the built manifest and overwrites the icons', () => {
    const icons = writeIcons();
    const outDir = fs.mkdtempSync(path.join(dir, 'dist-'));
    fs.writeFileSync(path.join(outDir, 'site.webmanifest'), '{"name":"x"}');
    writeBrandAssets(outDir, 'Acme', icons);
    expect(JSON.parse(fs.readFileSync(path.join(outDir, 'site.webmanifest'), 'utf8')).name).toBe('Acme');
    expect(fs.readFileSync(path.join(outDir, 'favicon.ico'), 'utf8')).toBe('icon:favicon.ico');
  });

  it('skips the manifest when the build has none', () => {
    const outDir = fs.mkdtempSync(path.join(dir, 'dist-'));
    writeBrandAssets(outDir, 'Acme', new Map());
    expect(fs.existsSync(path.join(outDir, 'site.webmanifest'))).toBe(false);
  });
});
