// Proves nomad/hubspot.env.tpl renders exactly the variables the hubspot-leads settings schema
// requires, only from a complete secret, and only into the hub app task.
import { envTemplateKeys } from '@repo/utils';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { hasTemplate, nomadDir, readTemplate, readTemplateIfPresent } from './env-template-test-helpers';

const VAULT_PATH = 'etc/data/boss/hubspot';
const SECRET_FIELDS = {
  HUBSPOT_ACCESS_TOKEN: 'access-token',
  HUBSPOT_PORTAL_ID: 'portal-id',
  HUBSPOT_CONTACT_OWNER_ID: 'contact-owner-id',
  HUBSPOT_FORM_ID_DEMAND_REQUEST: 'form-id-demand-request',
  HUBSPOT_DEMAND_REQUEST_OBJECT_TYPE_ID: 'demand-request-object-type-id',
};
const schemaPath = resolve(nomadDir, '../packages/plugins/hubspot-leads/schemas.ts');

function groupBody(job: string, name: string): string {
  const start = job.indexOf(`group "${name}"`);
  const next = job.indexOf('\n  group "', start + 1);
  return job.slice(start, next === -1 ? undefined : next);
}

describe.skipIf(!hasTemplate('hubspot.env.tpl') || !existsSync(schemaPath))('hubspot.env.tpl', () => {
  const template = readTemplateIfPresent('hubspot.env.tpl');

  it('sets the variables the settings schema requires', () => {
    const schema = readFileSync(schemaPath, 'utf8');
    const required = [...schema.matchAll(/envDefault\('(HUBSPOT_[A-Z_]+)'\)/g)].map((match) => match[1]);
    expect(required.length).toBeGreaterThan(0);
    expect([...envTemplateKeys(template)].sort()).toEqual([...required].sort());
    expect(Object.keys(SECRET_FIELDS).sort()).toEqual([...required].sort());
  });

  it('reads each variable from its field of the boss hubspot secret', () => {
    expect(template).toContain(`secret "${VAULT_PATH}"`);
    for (const [key, field] of Object.entries(SECRET_FIELDS)) {
      expect(template).toContain(`${key}={{ index $s "${field}" }}`);
    }
  });

  it('renders nothing unless the secret holds every field', () => {
    const guard = /\{\{ if and (?<terms>[^}]*) \}\}/.exec(template)?.groups?.terms ?? '';
    for (const field of Object.values(SECRET_FIELDS)) {
      expect(guard).toContain(`(index $s "${field}")`);
    }
  });

  it('is rendered by the app task of the hub job and not by the admin task', () => {
    const job = readTemplate('hub.hcl');
    expect(groupBody(job, 'app')).toContain('file("nomad/hubspot.env.tpl")');
    expect(groupBody(job, 'admin')).not.toContain('hubspot.env.tpl');
  });

  it.each(['brokkr.env.tpl', 'admin.env.tpl', 'netbird.env.tpl', 'rediscloud.env.tpl', 'hub-crypto.env.tpl'])(
    'is the only template that reads the secret: %s does not',
    (name) => {
      const other = readTemplateIfPresent(name);
      expect(other).not.toContain('HUBSPOT_ACCESS_TOKEN');
      expect(other).not.toContain(VAULT_PATH);
    },
  );
});
