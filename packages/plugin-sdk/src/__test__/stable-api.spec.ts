// proves the stable api report keeps untagged exports, declarations and members and drops @experimental ones.
// each case writes .d.ts fixtures into a temp package dir.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { stableApiReport } from '../../scripts/stable-api.mjs';

const dirs: string[] = [];

function packageWith(files: Record<string, string>): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'stable-api-')));
  dirs.push(dir);
  mkdirSync(join(dir, 'dist'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, 'dist', name), text);
  return dir;
}

function reportOf(files: Record<string, string>): string {
  const dir = packageWith(files);
  return stableApiReport(dir, join(dir, 'dist'), { '.': join(dir, 'dist', 'index.d.ts') });
}

const SHAPES = `/** kept */
export interface Stable {
    keep: string;
    /** @experimental */
    drop: number;
}
/** @experimental */
export interface Tagged {
    x: string;
}
type Local = {
    keep: string;
    /** @experimental */
    drop: string;
};
export declare const local: Local;
export declare class Guard {
    run(): void;
    /** @experimental */
    preview(): void;
}
/** first line
 * @experimental */
export declare const TOKEN: unique symbol;
export declare function stableFn(input: string): number;
`;

describe('stableApiReport', () => {
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('reports the stable exports and declarations without the tagged ones', () => {
    const report = reportOf({
      'index.d.ts': "export { Guard, Stable, Tagged, TOKEN } from './shapes';\nexport * from './more';\n",
      'more.d.ts': 'export declare function more(): void;\n',
      'shapes.d.ts': SHAPES,
    });

    expect(report).toBe(
      [
        '## exports .',
        '',
        'Guard',
        'Stable',
        'more',
        '',
        '## dist/more.d.ts',
        '',
        'export declare function more(): void;',
        '',
        '## dist/shapes.d.ts',
        '',
        'export interface Stable {',
        '    keep: string;',
        '}',
        'type Local = {',
        '    keep: string;',
        '};',
        'export declare const local: Local;',
        'export declare class Guard {',
        '    run(): void;',
        '}',
        'export declare function stableFn(input: string): number;',
        '',
      ].join('\n'),
    );
  });

  it('changes when a stable interface gains an untagged member', () => {
    const before = reportOf({ 'index.d.ts': "export * from './shapes';\n", 'shapes.d.ts': SHAPES });
    const after = reportOf({
      'index.d.ts': "export * from './shapes';\n",
      'shapes.d.ts': SHAPES.replace(
        '    keep: string;\n    /** @experimental */\n    drop: number;',
        '    keep: string;\n    added(): void;\n    /** @experimental */\n    drop: number;',
      ),
    });

    expect(after).not.toBe(before);
    expect(after).toContain('    added(): void;');
  });

  it('leaves the report alone when only tagged names and members are added', () => {
    const before = reportOf({ 'index.d.ts': "export * from './shapes';\n", 'shapes.d.ts': SHAPES });
    const after = reportOf({
      'index.d.ts': "export * from './shapes';\nexport * from './preview';\n",
      'preview.d.ts': '/** @experimental */\nexport declare function preview(): void;\n',
      'shapes.d.ts': SHAPES.replace(
        '    run(): void;\n',
        '    run(): void;\n    /** @experimental */\n    later(): void;\n',
      ),
    });

    expect(after).toBe(before);
  });
});
