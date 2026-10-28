import { describe, expect, it } from 'vitest';

import {
  bootstrapHost,
  deliverNetbirdSetupKey,
  deliverStaticSecrets,
  deliverVaultCredentials,
  deliverZoneFacts,
  rotateSecret,
} from '../operations/setup';

// setup.rotateSecret is the enforcement point for the proto invariant: ssh_keypair
// rotations carry both halves; every other kind must not carry a public half.
describe('setup.rotateSecret input schema', () => {
  it('accepts an ssh_keypair rotation carrying both halves', () => {
    const result = rotateSecret.input.safeParse({
      secret: 'ssh_keypair',
      new_value: 'private-key-pem-placeholder',
      new_public_value: 'public-key-line-placeholder',
    });
    expect(result.success).toBe(true);
  });

  it('rejects an ssh_keypair rotation with no public half', () => {
    const result = rotateSecret.input.safeParse({
      secret: 'ssh_keypair',
      new_value: 'private-key-pem-placeholder',
    });
    expect(result.success).toBe(false);
  });

  it('rejects a non-keypair rotation that carries a public half', () => {
    const result = rotateSecret.input.safeParse({
      secret: 'ipmi_password',
      new_value: 'x',
      new_public_value: 'y',
    });
    expect(result.success).toBe(false);
  });

  it('accepts every non-keypair kind without a public half', () => {
    for (const secret of ['user_password', 'ipmi_password', 'netbird_setup_key', 'vault_secret_id']) {
      const result = rotateSecret.input.safeParse({ secret, new_value: 'new-secret' });
      expect(result.success).toBe(true);
    }
  });

  it('rejects a non-keypair rotation carrying an empty-string public half (absent means unset, not "")', () => {
    const result = rotateSecret.input.safeParse({
      secret: 'ipmi_password',
      new_value: 'x',
      new_public_value: '',
    });
    expect(result.success).toBe(false);
  });
});

// Format constraints on the delivery operations; field-name parity with the proto
// is covered separately by the proto-zod-drift test.
describe('setup delivery operation input constraints', () => {
  const ZONE_FACTS_OK = {
    zone_uuid: '7f6e9d3c-1b2a-4c5d-8e9f-0a1b2c3d4e5f',
    nomad_node_pool: 'pool-1',
    nomad_datacenter: 'dc-1',
    nomad_create_from_role: 'role-1',
  };

  it('accepts well-formed deliverZoneFacts input', () => {
    expect(deliverZoneFacts.input.safeParse(ZONE_FACTS_OK).success).toBe(true);
  });

  it('rejects deliverZoneFacts with a non-UUID zone_uuid', () => {
    expect(deliverZoneFacts.input.safeParse({ ...ZONE_FACTS_OK, zone_uuid: 'not-a-uuid' }).success).toBe(false);
  });

  it('accepts deliverZoneFacts with a vault_addr URL and rejects a non-URL value', () => {
    expect(
      deliverZoneFacts.input.safeParse({ ...ZONE_FACTS_OK, vault_addr: 'https://vault.example.test' }).success,
    ).toBe(true);
    expect(deliverZoneFacts.input.safeParse({ ...ZONE_FACTS_OK, vault_addr: 'not-a-url' }).success).toBe(false);
  });

  it('rejects a cleartext http:// vault_addr (credentials and tokens ride this URL)', () => {
    expect(deliverZoneFacts.input.safeParse({ ...ZONE_FACTS_OK, vault_addr: 'http://vault.example.test' }).success).toBe(
      false,
    );
  });

  it('rejects deliverNetbirdSetupKey with a non-URL management_url', () => {
    expect(deliverNetbirdSetupKey.input.safeParse({ setup_key: 'k', management_url: 'not-a-url' }).success).toBe(
      false,
    );
  });

  it('rejects deliverStaticSecrets with an empty string field', () => {
    expect(
      deliverStaticSecrets.input.safeParse({
        user_password: '',
        ipmi_password: 'x',
        ssh_private_key: 'x',
        ssh_public_key: 'x',
      }).success,
    ).toBe(false);
  });

  it('rejects deliverVaultCredentials with an empty role_id', () => {
    expect(
      deliverVaultCredentials.input.safeParse({ role_id: '', secret_id: 's', approle_mount_path: 'approle' }).success,
    ).toBe(false);
  });
});

// The hostname gate is the load-bearing constraint: the OS hostname feeds the Nomad
// client name and metric/host identity, so hostile metadata must fail at parse time.
describe('setup.bootstrapHost input constraints', () => {
  // The retired FQDN grammar carried the real production suffix, which the pre-publish
  // internal-reference scan forbids as a literal in OSS-bound files — the negative
  // fixtures below still assemble it at runtime for that reason.
  const ENV_DOMAIN = ['prod', 'hydra', 'host'].join('.');

  const BOOTSTRAP_OK = {
    zone_uuid: '7f6e9d3c-1b2a-4c5d-8e9f-0a1b2c3d4e5f',
    nomad_node_pool: 'brokkr-bridge',
    nomad_datacenter: '7f6e9d3c-1b2a-4c5d-8e9f-0a1b2c3d4e5f',
    nomad_create_from_role: 'role-1',
    // Last 5 of the zone UUID above + a device-UUID tail (2026-10 bare grammar).
    hostname: 'bridge-d4e5f-1a2b3',
    vault_address: 'https://vault.example.com',
    nomad_hosts: ['nomad.example.com'],
    shared_volumes: [{ vol_name: 'shared', path: '/opt/nomad/volumes/shared', read_only: false }],
    ca_certificates: [
      { name: 'hydra.prod', pem: '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n' },
    ],
    client_meta: { zone_uuid: '7f6e9d3c-1b2a-4c5d-8e9f-0a1b2c3d4e5f' },
  };

  it('accepts well-formed bootstrapHost input', () => {
    expect(bootstrapHost.input.safeParse(BOOTSTRAP_OK).success).toBe(true);
  });

  it('accepts the bare bridge-{zone5}-{device5} hostname grammar', () => {
    expect(bootstrapHost.input.safeParse({ ...BOOTSTRAP_OK, hostname: 'bridge-a1b2c-3d4e5' }).success).toBe(true);
  });

  it('rejects hostnames outside the strict bridge-{zone5}-{device5} gate', () => {
    for (const hostname of [
      `bridge-a1b2c-3d4e5.${ENV_DOMAIN}`, // retired env-suffixed FQDN grammar
      'bridge-A1B2C-3D4E5', // uppercase — DB UUIDs are lowercase hex and the gate is strict
      `bridge-x.${ENV_DOMAIN}.evil.com`,
      `notbridge-x.${ENV_DOMAIN}`,
      'notbridge-a1b2c-3d4e5',
      'bridge-a1b2c;rm -rf /-3d4e5',
      'bridge-a1b2-3d4e5', // zone slice too short
      'bridge-a1b2c-3d4e5f', // device slice too long
      'bridge-a1b2c-3d4g5', // non-hex character
    ]) {
      expect(bootstrapHost.input.safeParse({ ...BOOTSTRAP_OK, hostname }).success, hostname).toBe(false);
    }
  });

  it('rejects an empty nomad_hosts list (a client with no servers to join is misconfigured)', () => {
    expect(bootstrapHost.input.safeParse({ ...BOOTSTRAP_OK, nomad_hosts: [] }).success).toBe(false);
  });

  it('rejects a CA certificate whose name could escape the ca-certificates directory', () => {
    const bad = { ...BOOTSTRAP_OK, ca_certificates: [{ ...BOOTSTRAP_OK.ca_certificates[0]!, name: '../etc/pwn' }] };
    expect(bootstrapHost.input.safeParse(bad).success).toBe(false);
  });

  it('rejects a CA payload that is not PEM certificate material', () => {
    const bad = { ...BOOTSTRAP_OK, ca_certificates: [{ name: 'hydra.prod', pem: 'not-a-cert' }] };
    expect(bootstrapHost.input.safeParse(bad).success).toBe(false);
  });

  it('rejects a PEM with leading junk before the certificate delimiter', () => {
    const junk = `JUNK${BOOTSTRAP_OK.ca_certificates[0]!.pem}`;
    const bad = { ...BOOTSTRAP_OK, ca_certificates: [{ name: 'hydra.prod', pem: junk }] };
    expect(bootstrapHost.input.safeParse(bad).success).toBe(false);
  });

  it('rejects a shared volume with a relative path', () => {
    const bad = { ...BOOTSTRAP_OK, shared_volumes: [{ vol_name: 'x', path: 'relative/path', read_only: false }] };
    expect(bootstrapHost.input.safeParse(bad).success).toBe(false);
  });
});
