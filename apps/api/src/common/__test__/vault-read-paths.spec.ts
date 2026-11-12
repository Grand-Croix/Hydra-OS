import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { hasTemplate, nomadDir, readTemplate } from './env-template-test-helpers';

const APP_NAMESPACE = 'boss';
const SECRET_READERS = hasTemplate('hub.hcl') ? readdirSync(nomadDir).filter((name) => /\.(tpl|hcl)$/.test(name)) : [];
const terraformDir = resolve(nomadDir, '../terraform');
const etcPaths = (text: string) => [...text.matchAll(/etc\/data\/([^/"\s]+)\/([^"\s}]*)/g)];

describe.skipIf(!hasTemplate('hub.hcl'))('Vault read paths of the nomad templates', () => {
  it.each(SECRET_READERS)('reads etc secrets from the app namespace only in %s', (name) => {
    for (const match of etcPaths(readTemplate(name))) {
      expect(match[1], match[0]).toBe(APP_NAMESPACE);
    }
  });

  it('reads at least one etc secret in the release env template', () => {
    expect(etcPaths(readTemplate('brokkr.env.tpl')).length).toBeGreaterThan(0);
  });

  it.skipIf(!existsSync(resolve(terraformDir, 'admin-oidc.tf')))(
    'reads each admin_oidc_path at a secret that terraform writes',
    () => {
      const terraform = readFileSync(resolve(terraformDir, 'admin-oidc.tf'), 'utf8');
      const metas = ['hub.hcl', 'instance.hcl'].flatMap((name) =>
        [...readTemplate(name).matchAll(/"etc\/data\/([^"]*admin-oidc)"/g)].map((match) => match[1]),
      );
      expect(metas.length).toBeGreaterThan(0);
      for (const path of metas) {
        expect(terraform, path).toContain(`"${path}"`);
      }
    },
  );
});
