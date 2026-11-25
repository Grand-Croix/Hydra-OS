import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND_ICONS } from './brand-icons';

const webRoot = path.resolve(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(webRoot, file), 'utf8');

function htmlIconHrefs(file: string): string[] {
  return [...read(file).matchAll(/<link rel="(?:icon|apple-touch-icon)" href="\/([^"]+)"/g)].map((m) => m[1]);
}

function manifestIconSrcs(): string[] {
  const manifest: { icons: { src: string }[] } = JSON.parse(read('public/site.webmanifest'));
  return manifest.icons.map((icon) => icon.src.replace(/^\//, ''));
}

describe('BRAND_ICONS', () => {
  it('lists exactly the icons the html entries and the manifest reference', () => {
    const referenced = new Set([
      ...htmlIconHrefs('index.html'),
      ...htmlIconHrefs('webvm-terminal.html'),
      ...manifestIconSrcs(),
    ]);
    expect([...referenced].sort()).toEqual([...BRAND_ICONS].sort());
  });

  it('ships every icon in public/', () => {
    for (const icon of BRAND_ICONS) {
      expect(fs.existsSync(path.join(webRoot, 'public', icon))).toBe(true);
    }
  });
});
