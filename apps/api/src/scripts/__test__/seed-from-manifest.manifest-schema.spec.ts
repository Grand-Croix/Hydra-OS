import { describe, expect, it } from 'vitest';
import { ManifestSchema } from '../layers/manifest-schema';

const SHA = 'a'.repeat(64);

const bareEntry = {
  kind: 'component',
  name: 'nvidia-driver-570',
  version: '570.1',
  filename: 'nvidia-driver-570.tar.zst',
  sha256: SHA,
  size: 1024,
  os_distro: 'ubuntu',
  os_version: '24.04',
  os_codename: 'noble',
  arch: 'amd64',
  variant: null,
  kernel: null,
  release_version: null,
  built_at: '2026-10-31T00:00:00Z',
  url: `https://assets.example.com/os-layers/blobs/sha256:${SHA}`,
  group: 'gpuDriver',
  display_name: 'NVIDIA driver 570',
  requires: [],
};

function bareManifest(layers: unknown[]) {
  return {
    schema_version: 7,
    version: '1.2.5',
    env: 'prod',
    generated_at: '2026-10-31T00:00:00Z',
    groups: [],
    layers,
  };
}

describe('ManifestSchema provenance fields', () => {
  it('accepts a manifest that carries every provenance field', () => {
    const parsed = ManifestSchema.parse({
      ...bareManifest([{ ...bareEntry, source_version: 'v1.0.0', built_by_pipeline_id: 100 }]),
      pipeline_id: 100,
      promoted_from: '1.2.4',
      promoted_at: '2026-10-31T01:00:00Z',
      promoted_by_pipeline_id: 101,
    });
    expect(parsed.pipeline_id).toBe(100);
    expect(parsed.layers[0]?.built_by_pipeline_id).toBe(100);
  });

  it('accepts a manifest with every provenance field absent', () => {
    const parsed = ManifestSchema.parse(bareManifest([bareEntry]));
    expect(parsed.pipeline_id).toBeUndefined();
    expect(parsed.layers[0]?.source_version).toBeUndefined();
    expect(parsed.layers[0]?.built_by_pipeline_id).toBeUndefined();
  });

  it('accepts a manifest with every provenance field set to null', () => {
    const parsed = ManifestSchema.parse({
      ...bareManifest([{ ...bareEntry, source_version: null, built_by_pipeline_id: null }]),
      pipeline_id: null,
      promoted_from: null,
      promoted_by_pipeline_id: null,
    });
    expect(parsed.pipeline_id).toBeNull();
    expect(parsed.layers[0]?.built_by_pipeline_id).toBeNull();
  });

  it('still rejects an unknown top-level field', () => {
    expect(() => ManifestSchema.parse({ ...bareManifest([bareEntry]), build_host: 'runner-1' })).toThrow();
  });

  it('still requires the artifact identity fields', () => {
    expect(() => ManifestSchema.parse(bareManifest([{ ...bareEntry, sha256: undefined }]))).toThrow();
  });
});
