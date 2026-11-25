// Proves: the hub job, its env templates and the instance templates agree on the staff hostname.
// Setup: reads the files of nomad/ and terraform/load-balancer.tf as text.
import { envTemplateStaticKeys } from '@repo/utils';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { resolveStaffHost } from '../staff-host';
import { hasTemplate, nomadDir, readTemplate } from './env-template-test-helpers';

describe.skipIf(!hasTemplate('hub.hcl'))('staff hostname wiring of the hub spec', () => {
  it('sets STAFF_BASE_URL from the staff_base_url meta', () => {
    expect(readTemplate('brokkr.env.tpl')).toMatch(/^STAFF_BASE_URL=\{\{ env "NOMAD_META_staff_base_url" \}\}$/m);
  });

  it('sets the staff_base_url meta from the staff hostname', () => {
    const spec = readTemplate('hub.hcl');

    expect(spec).toContain('staff_base_url        = "https://${local.staff_hostname}"');
    expect(spec).toMatch(/staff_hostname\s+= "hydraos-staff\./);
  });

  it('gives the staff hostname the scheme of the base URL and another host', () => {
    const spec = readTemplate('hub.hcl');
    const hostOf = (name: string) => new RegExp(`^\\s+${name}\\s+= "([^"]+)"$`, 'm').exec(spec)?.[1];

    expect(spec).toContain('base_url              = "https://${local.public_hostname}"');
    expect(hostOf('staff_hostname')).toBeDefined();
    expect(hostOf('staff_hostname')).not.toBe(hostOf('hostname'));
    expect(hostOf('staff_hostname')).not.toBe(hostOf('admin_hostname'));
  });

  it('gives the staff hostname the name and the service that terraform gives DNS', () => {
    const terraform = readFileSync(resolve(nomadDir, '../terraform/load-balancer.tf'), 'utf8');
    const [, hostname, serviceName] =
      /\n\s+staff = \{\n\s+hostname\s+= "([^"]+)"\n\s+service_name = "([^"]+)"/.exec(terraform) ?? [];
    const spec = readTemplate('hub.hcl');
    const serviceNames = [...spec.matchAll(/^\s+name\s+= "([^"]+)"$/gm)].map(([, name]) => name);

    expect(hostname).toBeDefined();
    expect(/^\s+staff_hostname\s+= "([^"]+)"$/m.exec(spec)?.[1]).toBe(`${hostname}.\${var.hh_env}.hydra.host`);
    expect(serviceNames).toContain(serviceName);
  });

  it('routes the staff hostname by Host with no path router', () => {
    const spec = readTemplate('hub.hcl');

    expect(spec).toContain('"traefik.http.routers.hydraos-staff.rule=Host(`${local.staff_hostname}`)",');
    expect(spec).not.toContain('hydraos-staff-legacy');
  });

  it('gives each router of the hub one rule, and binds it to a Host', () => {
    const labels = [
      ...readTemplate('hub.hcl').matchAll(/"traefik\.http\.routers\.((?:\$\{[^}]+\}|[^.\s"])+)\.([a-z.]+)=([^"]*)"/g),
    ].map(([, router = '', key = '', value = '']) => ({ router, key, value }));
    const routers = [...new Set(labels.map((label) => label.router))].sort();
    const boundToHost = labels
      .filter((label) => label.key === 'rule' && label.value.startsWith('Host('))
      .map((label) => label.router)
      .sort();

    expect(routers).toContain('${service.key}');
    expect(routers).toContain('hydraos-staff');
    expect(boundToHost).toEqual(routers);
  });

  it('changes the Host header of no front', () => {
    expect(readTemplate('hub.hcl')).not.toMatch(/passhostheader|customrequestheaders|forwardedheaders/i);
  });

  it('keeps the staff front out of the customer fronts', () => {
    const spec = readTemplate('hub.hcl');

    expect(spec.split('for_each = local.fronts')).toHaveLength(2);
    expect(spec).not.toMatch(/fronts\s+=.*staff/);
  });

  it('gives an instance no staff hostname', () => {
    expect(envTemplateStaticKeys(readTemplate('sandbox.env.tpl')).STAFF_BASE_URL).toBe('');
    expect(resolveStaffHost({ STAFF_BASE_URL: '', BASE_URL: 'https://hub.example.com' })).toBeNull();
    expect(readTemplate('instance.hcl')).not.toMatch(/staff/i);
  });
});
