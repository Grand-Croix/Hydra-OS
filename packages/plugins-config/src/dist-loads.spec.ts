import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const pkgRoot = fileURLToPath(new URL('..', import.meta.url));
const srcDir = join(pkgRoot, 'src');
const outDir = join(pkgRoot, 'node_modules', '.cache', 'dist-loads');
const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');

describe('built dist', () => {
  it('uses an explicit extension on every relative import', () => {
    const files = readdirSync(srcDir).filter((f) => f.endsWith('.ts') && !f.endsWith('.spec.ts'));
    for (const file of files) {
      const source = readFileSync(join(srcDir, file), 'utf8');
      const bare = [...source.matchAll(/from '(\.\.?\/[^']*)'/g)]
        .map((m) => m[1])
        .filter((specifier) => !/\.[cm]?js$/.test(specifier));
      expect(bare, file).toEqual([]);
    }
  });

  it('loads through require() from CommonJS', () => {
    execFileSync(process.execPath, [join(pkgRoot, 'scripts', 'generate-optional-frontend.mjs')], { stdio: 'pipe' });
    rmSync(outDir, { recursive: true, force: true });
    mkdirSync(outDir, { recursive: true });
    execFileSync(
      process.execPath,
      [tsc, '-p', join(pkgRoot, 'tsconfig.json'), '--outDir', outDir, '--noCheck', '--incremental', 'false'],
      { stdio: 'pipe' },
    );
    const script = `require(${JSON.stringify(join(outDir, 'index.js'))}); process.stdout.write('loaded');`;
    const out = execFileSync(process.execPath, ['-e', script], {
      stdio: 'pipe',
      env: { ...process.env, HH_FORCE_BOSS: 'true' },
    }).toString();
    expect(out.endsWith('loaded')).toBe(true);
  }, 60_000);
});
