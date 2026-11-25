// proves the shared plugin frontend import block flags server-only imports in reactConfig and in the repository root config.
import { ESLint } from 'eslint';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { ALLOWED_IMPORTS, REJECTED_IMPORTS } from './plugin-frontend-specimens.js';
import { pluginFrontendImports } from './plugin-frontend.js';
import { reactConfig } from './react.js';

const HERE = import.meta.dirname;
const REPO_ROOT = join(HERE, '..', '..');
const NODE_FS = "import { readFileSync } from 'node:fs';\nexport { readFileSync };\n";

const blockOnly = new ESLint({
  cwd: HERE,
  overrideConfigFile: true,
  overrideConfig: [{ files: ['**/*.{ts,tsx}'], languageOptions: { sourceType: 'module' } }, pluginFrontendImports],
});
const repoRoot = new ESLint({ cwd: REPO_ROOT });

async function restrictedImports(eslint, filePath, code) {
  const results = await eslint.lintText(code, { filePath });
  assert.equal(results.length, 1, `${filePath} was not linted`);
  return results[0].messages.filter((message) => message.ruleId === 'no-restricted-imports').length;
}

describe('plugin frontend imports', () => {
  it('flags a node built-in in plugin frontend code', async () => {
    assert.equal(await restrictedImports(blockOnly, join(HERE, 'frontend/widget.tsx'), NODE_FS), 1);
  });

  it('flags the root database import in a frontend manifest', async () => {
    const code = "import { PrismaClient } from '@repo/database';\nexport { PrismaClient };\n";
    assert.equal(await restrictedImports(blockOnly, join(HERE, 'plugin-frontend.ts'), code), 1);
  });

  it('flags a database subpath other than the enums', async () => {
    const code =
      "import { macAddressExtension } from '@repo/database/extensions/mac-address';\nexport { macAddressExtension };\n";
    assert.equal(await restrictedImports(blockOnly, join(HERE, 'frontend/widget.tsx'), code), 1);
  });

  it('flags the spec-only sdk testing helpers', async () => {
    const code = "import * as testing from '@hydrahost/plugin-sdk/testing';\nexport { testing };\n";
    assert.equal(await restrictedImports(blockOnly, join(HERE, 'frontend/index.ts'), code), 1);
  });

  it('allows the database enums and the ui components', async () => {
    const code = [
      "import { DeviceStatus } from '@repo/database/enums';",
      "import { Card } from '@repo/ui/components/card';",
      'export { Card, DeviceStatus };',
      '',
    ].join('\n');
    assert.equal(await restrictedImports(blockOnly, join(HERE, 'frontend/widget.tsx'), code), 0);
  });

  it('flags a host alias import in plugin frontend code', async () => {
    const atAlias = "import x from '@/lib/api';\nexport { x };\n";
    const tildeAlias = "import y from '~/lib/api';\nexport { y };\n";
    assert.equal(await restrictedImports(blockOnly, join(HERE, 'frontend/widget.tsx'), atAlias), 1);
    assert.equal(await restrictedImports(blockOnly, join(HERE, 'plugin-frontend.ts'), tildeAlias), 1);
  });

  it('allows a scoped package that starts with @', async () => {
    const code = "import { Button } from '@repo/ui/components/button';\nexport { Button };\n";
    assert.equal(await restrictedImports(blockOnly, join(HERE, 'frontend/widget.tsx'), code), 0);
  });

  it('skips test files and backend code', async () => {
    assert.equal(await restrictedImports(blockOnly, join(HERE, 'frontend/__test__/widget.spec.ts'), NODE_FS), 0);
    assert.equal(await restrictedImports(blockOnly, join(HERE, 'backend/service.ts'), NODE_FS), 0);
  });

  it('reports every rejected specimen and none of the allowed ones', async () => {
    const filePath = join(HERE, 'frontend/widget.tsx');
    const statement = (source) => `import x from '${source}';\nexport { x };\n`;
    for (const source of REJECTED_IMPORTS) {
      assert.equal(await restrictedImports(blockOnly, filePath, statement(source)), 1, `${source} was not reported`);
    }
    for (const source of ALLOWED_IMPORTS) {
      assert.equal(await restrictedImports(blockOnly, filePath, statement(source)), 0, `${source} was reported`);
    }
  });

  it('ships the block in the react config', () => {
    assert.ok(reactConfig.includes(pluginFrontendImports));
  });

  it('applies the block from the repository root config to plugin frontends and not to apps/web', async () => {
    const pluginFile = join(REPO_ROOT, 'packages/plugins/hello-world/frontend/fixture.ts');
    assert.equal(await restrictedImports(repoRoot, pluginFile, NODE_FS), 1);
    assert.equal(await restrictedImports(repoRoot, join(REPO_ROOT, 'apps/web/vite.config.ts'), NODE_FS), 0);
  });
});
