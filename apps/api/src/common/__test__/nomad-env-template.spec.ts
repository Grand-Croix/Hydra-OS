import { describe, expect, it } from 'vitest';
import { groupBody, hasTemplate, readTemplate, readTemplateIfPresent } from './env-template-test-helpers';

const VAULT_PATH = 'nomad/creds/brokkr';

describe.skipIf(!hasTemplate('nomad.env.tpl'))('nomad.env.tpl', () => {
  const template = readTemplateIfPresent('nomad.env.tpl');

  it('turns the nomad plugin on and renders its token from the nomad/creds/brokkr role', () => {
    expect(template).toContain('HYDRAOS_PLUGIN_NOMAD_ENABLED=true');
    expect(template).toContain(`secret "${VAULT_PATH}"`);
    expect(template).toContain('NOMAD_TOKEN={{ .Data.secret_id }}');
  });

  it('is rendered by the app task of the hub job and not by the admin task', () => {
    const job = readTemplate('hub.hcl');
    expect(groupBody(job, 'app')).toContain('file("nomad/nomad.env.tpl")');
    expect(groupBody(job, 'admin')).not.toContain('nomad.env.tpl');
  });

  it.each(['brokkr.env.tpl', 'admin.env.tpl', 'preview.env.tpl', 'sandbox.env.tpl', 'netbird.env.tpl'])(
    'is the only template that names the nomad token: %s does not',
    (name) => {
      const other = readTemplateIfPresent(name);
      expect(other).not.toContain('NOMAD_TOKEN');
      expect(other).not.toContain(VAULT_PATH);
    },
  );
});
