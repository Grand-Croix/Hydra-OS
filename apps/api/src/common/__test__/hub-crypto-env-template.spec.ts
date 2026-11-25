import { describe, expect, it } from 'vitest';
import { groupBody, hasTemplate, readTemplate, readTemplateIfPresent } from './env-template-test-helpers';

const HUB_KEY = 'HYDRAOS_HUB_PRIVATE_KEY';
const VAULT_PATH = 'etc/data/boss/hub-crypto';

describe.skipIf(!hasTemplate('hub-crypto.env.tpl'))('hub-crypto.env.tpl', () => {
  const template = readTemplateIfPresent('hub-crypto.env.tpl');

  it('reads the hub key from the boss hub-crypto secret', () => {
    expect(template).toContain(`secret "${VAULT_PATH}"`);
    expect(template).toContain(`${HUB_KEY}={{ .Data.data.private_key }}`);
  });

  it('is rendered by the app task of the hub job and not by the admin task', () => {
    const job = readTemplate('hub.hcl');
    expect(groupBody(job, 'app')).toContain('file("nomad/hub-crypto.env.tpl")');
    expect(groupBody(job, 'admin')).not.toContain('hub-crypto.env.tpl');
  });

  it.each(['brokkr.env.tpl', 'admin.env.tpl', 'sandbox.env.tpl', 'netbird.env.tpl'])(
    'is the only template that names the hub key: %s does not',
    (name) => {
      const other = readTemplateIfPresent(name);
      expect(other).not.toContain(HUB_KEY);
      expect(other).not.toContain(VAULT_PATH);
    },
  );
});
