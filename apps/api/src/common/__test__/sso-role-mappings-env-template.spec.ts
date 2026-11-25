// Proves that the release template gives the hub the role mappings of its SSO provider and no other
// part of the provider, and that terraform-config/sso.tf forgets the mappings with no destroy.
import { isOwnerCapable } from '@repo/auth/rbac';
import { envTemplateKeys } from '@repo/utils';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseOperatorSsoEnv } from '../../organizations/sso/operator-sso-seed';
import { MAIN_APP_PERMISSIONS, MAIN_APP_SYSTEM_ROLES } from '../../permissions/permissions.constants';
import { hasTemplate, nomadDir, readTemplateIfPresent } from './env-template-test-helpers';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const MAPPINGS_LINE = /^HYDRAOS_BOOTSTRAP_SSO_ROLE_MAPPINGS='(.+)'$/gm;
const HUB_ROLE_KEYS = { 'hydraos.admin': 'admin', 'hydraos.operator': 'operator', 'hydraos.reader': 'reader' };

const renderedMappings = (template: string) => [...template.matchAll(MAPPINGS_LINE)].map((match) => match[1]);

function blockDepthAt(template: string, key: string): number {
  let depth = 0;
  for (const line of template.split('\n')) {
    if (line.startsWith(`${key}=`)) return depth;
    depth += [...line.matchAll(/\{\{-?\s*(with|if|range)\b/g)].length;
    depth -= [...line.matchAll(/\{\{-?\s*end\s*-?\}\}/g)].length;
  }
  return -1;
}

describe.skipIf(!hasTemplate('brokkr.env.tpl'))('SSO role mappings of nomad/brokkr.env.tpl', () => {
  const template = readTemplateIfPresent('brokkr.env.tpl');
  const rendered = renderedMappings(template);

  it('renders the three hub role keys once, as a JSON object that the seed accepts', () => {
    expect(rendered).toHaveLength(1);
    expect(
      parseOperatorSsoEnv({ HYDRAOS_OPERATOR_ORG_ID: ORG_ID, HYDRAOS_BOOTSTRAP_SSO_ROLE_MAPPINGS: rendered[0] }),
    ).toEqual({ mode: 'mappings', organizationId: ORG_ID, roleMappings: HUB_ROLE_KEYS });
  });

  it('maps each key to a system role that is not owner-capable', () => {
    const ownerCapable = (slug: string) => {
      const role = MAIN_APP_SYSTEM_ROLES.find((candidate) => candidate.slug === slug);
      expect(role, slug).toBeDefined();
      return isOwnerCapable(MAIN_APP_PERMISSIONS, role?.permissions ?? []);
    };

    expect(ownerCapable('owner')).toBe(true);
    for (const slug of Object.values(HUB_ROLE_KEYS)) {
      expect(ownerCapable(slug), slug).toBe(false);
    }
  });

  it('sets no other SSO bootstrap key, so the seed never writes the provider', () => {
    const keys = envTemplateKeys(template);

    expect([...keys].filter((key) => key.startsWith('HYDRAOS_BOOTSTRAP_SSO_'))).toEqual([
      'HYDRAOS_BOOTSTRAP_SSO_ROLE_MAPPINGS',
    ]);
    expect(keys.has('HYDRAOS_OPERATOR_ORG_ID')).toBe(true);
  });

  it('is a literal outside every Vault block', () => {
    expect(rendered[0]).not.toContain('{{');
    expect(blockDepthAt(template, 'HYDRAOS_BOOTSTRAP_SSO_ROLE_MAPPINGS')).toBe(0);
    expect(blockDepthAt(template, 'HYDRAOS_BOOTSTRAP_API_KEY')).toBe(1);
  });

  it.skipIf(!hasTemplate('sandbox.env.tpl'))('is the value that sandbox.env.tpl gives a preview', () => {
    expect(renderedMappings(readTemplateIfPresent('sandbox.env.tpl'))).toEqual(rendered);
  });
});

const ssoTf = resolve(nomadDir, '../terraform-config/sso.tf');

describe.skipIf(!existsSync(ssoTf))('terraform-config/sso.tf', () => {
  const terraform = existsSync(ssoTf) ? readFileSync(ssoTf, 'utf8') : '';

  it('declares no role mapping and reads no role', () => {
    expect(terraform).not.toMatch(/resource\s+"hydraos_sso_role_mapping"/);
    expect(terraform).not.toMatch(/data\s+"hydraos_role"/);
    expect(terraform).not.toContain('sso_role_mappings');
  });

  it('forgets the role mappings of the state with no destroy', () => {
    expect(terraform).toMatch(
      /removed\s*\{\s*from\s*=\s*hydraos_sso_role_mapping\.claim\s*lifecycle\s*\{\s*destroy\s*=\s*false\s*\}\s*\}/,
    );
  });

  it('keeps the roles claim on the provider resource', () => {
    expect(terraform).toMatch(/resource "hydraos_sso_provider" "zitadel" \{[^}]*roles_claim_name\s*=\s*"groups"/);
  });
});
