// pins the 1.0.0 core contract table: ids, grammar, keys, cardinality, selection and fallbacks
import { describe, expect, it } from 'vitest';

import { CORE_CONTRACTS } from '../contracts';
import { organizationSsoProviderId } from '../core-policies';

const CORE_CONTRACT_ID = /^hydraos\/[a-z][a-z0-9]*(-[a-z0-9]+)*\/v[1-9][0-9]*$/;
const CONTRACT_KEY = /^[A-Z][A-Z0-9_]*$/;

describe('CORE_CONTRACTS', () => {
  it('defines exactly the thirteen core contract ids', () => {
    expect(Object.keys(CORE_CONTRACTS).sort()).toEqual([
      'hydraos/billing/v1',
      'hydraos/crm/v1',
      'hydraos/east-west-fabric/v1',
      'hydraos/email-transport/v1',
      'hydraos/geocoder/v1',
      'hydraos/lead-capture/v1',
      'hydraos/operator-policy/v1',
      'hydraos/org-type-policy/v1',
      'hydraos/provision-approval/v1',
      'hydraos/sdn-provider/v1',
      'hydraos/staff-policy/v1',
      'hydraos/supply-tenancy-policy/v1',
      'hydraos/zone-telemetry-policy/v1',
    ]);
  });

  it('writes every id in the contract id grammar and repeats it in its definition', () => {
    const entries = Object.entries(CORE_CONTRACTS);
    expect(entries).toHaveLength(13);
    for (const [key, definition] of entries) {
      expect(key).toMatch(CORE_CONTRACT_ID);
      expect(definition.id).toBe(key);
    }
  });

  it('keys only the east-west fabric, by the closed zone network types', () => {
    const keys = Object.values(CORE_CONTRACTS).flatMap((definition) =>
      'keys' in definition ? definition.keys : [],
    );
    expect(keys).toEqual(['ROCE', 'ETHERNET', 'INFINIBAND']);
    for (const key of keys) expect(key).toMatch(CONTRACT_KEY);
  });

  it('gives each contract its cardinality', () => {
    expect(Object.fromEntries(Object.values(CORE_CONTRACTS).map((definition) => [definition.id, definition.cardinality]))).toEqual({
      'hydraos/geocoder/v1': 'one',
      'hydraos/lead-capture/v1': 'one',
      'hydraos/crm/v1': 'one',
      'hydraos/email-transport/v1': 'one',
      'hydraos/east-west-fabric/v1': 'one-per-key',
      'hydraos/sdn-provider/v1': 'many',
      'hydraos/operator-policy/v1': 'one',
      'hydraos/org-type-policy/v1': 'one',
      'hydraos/supply-tenancy-policy/v1': 'one',
      'hydraos/zone-telemetry-policy/v1': 'one',
      'hydraos/staff-policy/v1': 'one',
      'hydraos/provision-approval/v1': 'one',
      'hydraos/billing/v1': 'one',
    });
  });

  it('runs only lead capture on the web', () => {
    const web = Object.values(CORE_CONTRACTS)
      .filter((definition) => definition.runsOn === 'web')
      .map((definition) => definition.id);
    expect(web).toEqual(['hydraos/lead-capture/v1']);
  });

  it('marks provision approval and billing as presence contracts', () => {
    const presence = Object.values(CORE_CONTRACTS)
      .filter((definition) => 'presence' in definition && definition.presence === true)
      .map((definition) => definition.id);
    expect(presence).toEqual(['hydraos/provision-approval/v1', 'hydraos/billing/v1']);
  });

  it('selects the five policy contracts only through bind', () => {
    const explicit = Object.values(CORE_CONTRACTS)
      .filter((definition) => 'selection' in definition && definition.selection === 'explicit')
      .map((definition) => definition.id);
    expect(explicit).toEqual([
      'hydraos/operator-policy/v1',
      'hydraos/org-type-policy/v1',
      'hydraos/supply-tenancy-policy/v1',
      'hydraos/zone-telemetry-policy/v1',
      'hydraos/staff-policy/v1',
    ]);
  });

  it('names the core fallback of each contract that has one', () => {
    const fallbacks = Object.fromEntries(
      Object.values(CORE_CONTRACTS).flatMap((definition) =>
        'fallback' in definition ? [[definition.id, definition.fallback]] : [],
      ),
    );
    expect(fallbacks).toEqual({
      'hydraos/email-transport/v1': 'core-smtp',
      'hydraos/operator-policy/v1': 'core-designation',
      'hydraos/org-type-policy/v1': 'core-demand-customer',
      'hydraos/supply-tenancy-policy/v1': 'core-single-supply',
      'hydraos/zone-telemetry-policy/v1': 'core-hub-telemetry',
      'hydraos/staff-policy/v1': 'core-no-staff',
    });
  });
});

describe('organizationSsoProviderId', () => {
  it('puts the organization id after the org- prefix', () => {
    expect(organizationSsoProviderId('7c1e9a')).toBe('org-7c1e9a');
    expect(organizationSsoProviderId('')).toBe('org-');
  });
});
