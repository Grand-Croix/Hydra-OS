import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { FAILURE_DETAIL_LEVELS } from '../failure-detail';

import {
  bootstrapHost,
  collectNetworkPath,
  deliverNetbirdSetupKey,
  deliverNetworkConfig,
  deliverNomadCerts,
  deliverStaticSecrets,
  deliverZoneFacts,
  inspectNetworkConfig,
  NETWORK_CONFIG_TRIAL_TIMEOUT_DEFAULT_S,
  operations,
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
    for (const secret of ['user_password', 'ipmi_password']) {
      const result = rotateSecret.input.safeParse({ secret, new_value: 'new-secret' });
      expect(result.success).toBe(true);
    }
  });

  it('rejects a NetBird setup key rotation: a key is delivered with setup.deliverNetbirdSetupKey', () => {
    expect(rotateSecret.input.safeParse({ secret: 'netbird_setup_key', new_value: 'nb-key' }).success).toBe(false);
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

  it('rejects deliverNetbirdSetupKey with a non-URL management_url', () => {
    expect(deliverNetbirdSetupKey.input.safeParse({ setup_key: 'k', management_url: 'not-a-url' }).success).toBe(false);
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

  const CERT_PEM = '-----BEGIN CERTIFICATE-----\nleaf\n-----END CERTIFICATE-----\n';
  const NOMAD_CERTS_OK = {
    certificate: CERT_PEM,
    private_key: '-----BEGIN PRIVATE KEY-----\nkey\n-----END PRIVATE KEY-----\n',
    ca_chain: [CERT_PEM],
    expires_at: '2027-01-01T00:00:00.000Z',
  };

  it('accepts well-formed deliverNomadCerts input', () => {
    expect(deliverNomadCerts.input.safeParse(NOMAD_CERTS_OK).success).toBe(true);
  });

  it('rejects deliverNomadCerts when the certificate or a chain entry is not PEM', () => {
    expect(deliverNomadCerts.input.safeParse({ ...NOMAD_CERTS_OK, certificate: 'not-pem' }).success).toBe(false);
    expect(deliverNomadCerts.input.safeParse({ ...NOMAD_CERTS_OK, ca_chain: ['not-pem'] }).success).toBe(false);
  });

  it('rejects deliverNomadCerts with an empty chain or a non-datetime expiry', () => {
    expect(deliverNomadCerts.input.safeParse({ ...NOMAD_CERTS_OK, ca_chain: [] }).success).toBe(false);
    expect(deliverNomadCerts.input.safeParse({ ...NOMAD_CERTS_OK, expires_at: 'soon' }).success).toBe(false);
  });
});

// The two-stage fields are additive: a single-file payload parses to the same shape as before
// plus the defaults, so an unchanged hub keeps working against the widened schema.
describe('setup.deliverNetworkConfig two-stage input', () => {
  const SINGLE_FILE = { netplan_yaml: 'network:\n  version: 2\n', hosts_entries: [] };

  it('fills protected_netplan_yaml, protected_interface and trial_timeout_s with defaults', () => {
    const parsed = deliverNetworkConfig.input.parse(SINGLE_FILE);
    expect(parsed).toEqual({
      ...SINGLE_FILE,
      apply: false,
      protected_netplan_yaml: '',
      protected_interface: '',
      trial_timeout_s: NETWORK_CONFIG_TRIAL_TIMEOUT_DEFAULT_S,
    });
  });

  it('accepts a two-stage payload', () => {
    const result = deliverNetworkConfig.input.safeParse({
      ...SINGLE_FILE,
      apply: true,
      protected_netplan_yaml: 'network:\n  version: 2\n  ethernets:\n    eno8: {}\n',
      protected_interface: 'eno8',
      trial_timeout_s: 60,
    });
    expect(result.success).toBe(true);
  });

  it('rejects a protected_interface that is not a plausible Linux interface name', () => {
    for (const protected_interface of ['eth0:1', 'a'.repeat(16), 'en o1', 'eno1/2']) {
      expect(deliverNetworkConfig.input.safeParse({ ...SINGLE_FILE, protected_interface }).success).toBe(false);
    }
  });

  it('rejects a non-integer, zero, or oversized trial_timeout_s', () => {
    for (const trial_timeout_s of [0, 1.5, 3601, -1]) {
      expect(deliverNetworkConfig.input.safeParse({ ...SINGLE_FILE, trial_timeout_s }).success).toBe(false);
    }
  });

  it('accepts every documented step status on the output side', () => {
    for (const status of ['changed', 'unchanged', 'pending', 'confirmed', 'reverted', 'unknown']) {
      const result = deliverNetworkConfig.output.safeParse({
        applied: true,
        steps: [{ step: 'stage_b', status, detail: 'pending confirmation until 2026-01-01T00:00:00.000Z' }],
      });
      expect(result.success, status).toBe(true);
    }
    expect(
      deliverNetworkConfig.output.safeParse({ applied: true, steps: [{ step: 'stage_b', status: 'failed' }] }).success,
    ).toBe(false);
  });
});

describe('setup.collectNetworkPath schemas', () => {
  it('requires a non-empty hub_address', () => {
    expect(collectNetworkPath.input.safeParse({ hub_address: '' }).success).toBe(false);
    expect(collectNetworkPath.input.safeParse({ hub_address: 'hub.example.com' }).success).toBe(true);
    expect(collectNetworkPath.input.safeParse({ hub_address: '203.0.113.10' }).success).toBe(true);
  });

  it('accepts an on-link path (empty via) and requires a plausible interface name', () => {
    expect(
      collectNetworkPath.output.safeParse({ interface: 'eno8', via: '', source_address: '10.0.0.2' }).success,
    ).toBe(true);
    expect(
      collectNetworkPath.output.safeParse({ interface: 'bond0.121', via: '10.0.0.1', source_address: '' }).success,
    ).toBe(true);
    expect(collectNetworkPath.output.safeParse({ interface: '', via: '', source_address: '' }).success).toBe(false);
  });
});

describe('setup.inspectNetworkConfig schemas', () => {
  const DIGEST_ABSENT = { name: '00-hydra.yaml', present: false, sha256: '', size_bytes: 0 };
  const DIGEST_PRESENT = { name: '00-hydra.yaml', present: true, sha256: 'a'.repeat(64), size_bytes: 42 };

  const OUTPUT_OK = {
    netplan: { staged: DIGEST_PRESENT, installed: DIGEST_PRESENT, matches: true },
    protected_netplan: { staged: DIGEST_ABSENT, installed: DIGEST_ABSENT, matches: false },
    pending_trial: { open: false, kind: '', deadline: '', target_path: '' },
    unmanaged_netplan_files: [],
  };

  it('takes no input and accepts the empty object', () => {
    expect(inspectNetworkConfig.input.safeParse({}).success).toBe(true);
  });

  it('accepts absent files: a zone controller that never had a config installed is a normal state', () => {
    expect(inspectNetworkConfig.output.safeParse(OUTPUT_OK).success).toBe(true);
  });

  it('accepts an open trial carrying its deadline', () => {
    const result = inspectNetworkConfig.output.safeParse({
      ...OUTPUT_OK,
      pending_trial: {
        open: true,
        kind: 'netplan-try',
        deadline: '2026-11-11T14:02:00.000Z',
        target_path: '/etc/netplan/01-hydra-protected.yaml',
      },
    });
    expect(result.success).toBe(true);
  });

  it('rejects a sha256 that is not lowercase hex of the right length', () => {
    const notHex = { ...DIGEST_PRESENT, sha256: 'Z'.repeat(64) };
    expect(
      inspectNetworkConfig.output.safeParse({ ...OUTPUT_OK, netplan: { ...OUTPUT_OK.netplan, staged: notHex } })
        .success,
    ).toBe(false);
    const short = { ...DIGEST_PRESENT, sha256: 'a'.repeat(63) };
    expect(
      inspectNetworkConfig.output.safeParse({ ...OUTPUT_OK, netplan: { ...OUTPUT_OK.netplan, staged: short } }).success,
    ).toBe(false);
  });

  it('rejects a negative size and a non-integer size', () => {
    for (const size_bytes of [-1, 1.5]) {
      const bad = { ...DIGEST_PRESENT, size_bytes };
      expect(
        inspectNetworkConfig.output.safeParse({ ...OUTPUT_OK, netplan: { ...OUTPUT_OK.netplan, staged: bad } }).success,
        String(size_bytes),
      ).toBe(false);
    }
  });

  it('rejects a trial kind outside the marker vocabulary', () => {
    const result = inspectNetworkConfig.output.safeParse({
      ...OUTPUT_OK,
      pending_trial: { ...OUTPUT_OK.pending_trial, open: true, kind: 'firewall-try' },
    });
    expect(result.success).toBe(false);
  });

  it('rejects a deadline that is not ISO 8601', () => {
    const result = inspectNetworkConfig.output.safeParse({
      ...OUTPUT_OK,
      pending_trial: { ...OUTPUT_OK.pending_trial, open: true, kind: 'timer', deadline: 'in 2 minutes' },
    });
    expect(result.success).toBe(false);
  });
});

// The hostname gate is the load-bearing constraint: the OS hostname feeds the Nomad
// client name and metric/host identity, so hostile metadata must fail at parse time.
describe('setup.bootstrapHost input constraints', () => {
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
    ca_certificates: [{ name: 'hydra.prod', pem: '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n' }],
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

// One valid payload per setup input; the failure-detail cases below run against each.
const SETUP_INPUT_SAMPLES: Record<string, { schema: z.ZodTypeAny; sample: Record<string, unknown> }> = {
  deliverZoneFacts: {
    schema: deliverZoneFacts.input,
    sample: {
      zone_uuid: '123e4567-e89b-12d3-a456-426614174000',
      nomad_node_pool: 'pool',
      nomad_datacenter: 'dc',
      nomad_create_from_role: 'role',
    },
  },
  deliverStaticSecrets: {
    schema: deliverStaticSecrets.input,
    sample: { user_password: 'p', ipmi_password: 'i', ssh_private_key: 'k', ssh_public_key: 'ssh-ed25519 AAAA x' },
  },
  deliverNetbirdSetupKey: {
    schema: deliverNetbirdSetupKey.input,
    sample: { setup_key: 'k', management_url: 'https://nb.example.com' },
  },
  collectNetworkPath: { schema: collectNetworkPath.input, sample: { hub_address: '10.0.0.1' } },
  inspectNetworkConfig: { schema: inspectNetworkConfig.input, sample: {} },
  deliverNetworkConfig: {
    schema: deliverNetworkConfig.input,
    sample: { netplan_yaml: 'network: {}', hosts_entries: [] },
  },
  rotateSecret: { schema: rotateSecret.input, sample: { secret: 'user_password', new_value: 'v' } },
  bootstrapHost: {
    schema: bootstrapHost.input,
    sample: {
      zone_uuid: '7f6e9d3c-1b2a-4c5d-8e9f-0a1b2c3d4e5f',
      nomad_node_pool: 'brokkr-bridge',
      nomad_datacenter: 'd4e5f',
      nomad_create_from_role: 'role-1',
      hostname: 'bridge-d4e5f-1a2b3',
      vault_address: 'https://vault.example.com',
      nomad_hosts: ['nomad.example.com'],
      shared_volumes: [],
      ca_certificates: [],
      client_meta: {},
    },
  },
};

describe('setup inputs: failure_detail_level', () => {
  it('has a sample for every setup operation (deliverNomadCerts is checked on its own)', () => {
    expect(new Set([...Object.keys(SETUP_INPUT_SAMPLES), 'deliverNomadCerts'])).toEqual(
      new Set(Object.keys(operations)),
    );
  });

  for (const [name, { schema, sample }] of Object.entries(SETUP_INPUT_SAMPLES)) {
    it(`${name}: accepts each level, keeps absence absent, and rejects an unknown level`, () => {
      for (const level of FAILURE_DETAIL_LEVELS) {
        expect(schema.parse({ ...sample, failure_detail_level: level }).failure_detail_level).toBe(level);
      }
      expect(schema.parse(sample)).not.toHaveProperty('failure_detail_level');
      expect(schema.safeParse({ ...sample, failure_detail_level: 'everything' }).success).toBe(false);
    });
  }

  it('deliverNomadCerts carries the field too', () => {
    expect(deliverNomadCerts.input.shape.failure_detail_level.safeParse('journal').success).toBe(true);
  });

  it('an agent that predates the field strips it instead of refusing the job', () => {
    const old = deliverZoneFacts.input.omit({ failure_detail_level: true });
    const parsed = old.parse({ ...SETUP_INPUT_SAMPLES['deliverZoneFacts']!.sample, failure_detail_level: 'journal' });
    expect(parsed).not.toHaveProperty('failure_detail_level');
  });
});
