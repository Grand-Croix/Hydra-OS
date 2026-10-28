import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildPrunableLayerFilter, buildReferencedLayerFilter } from '../layers/prune-filters';

const REPO_ROOT = join(process.cwd(), '..', '..');
const UNGUARDED_LAYER_LIST_RELATIONS = ['artifacts', 'relationsTo'];

function layerListRelationsInSchema(): string[] {
  const schema = readFileSync(join(REPO_ROOT, 'packages/database/prisma/models/layers.prisma'), 'utf8');
  const body = schema.slice(schema.indexOf('model Layer {'));
  const end = body.indexOf('\n}');
  const fields: string[] = [];
  for (const line of body.slice(0, end).split('\n').slice(1)) {
    const m = /^\s{2}([A-Za-z_][A-Za-z0-9_]*)\s+[A-Za-z_][A-Za-z0-9_]*\[\]/.exec(line);
    if (m) fields.push(m[1]);
  }
  return fields;
}

describe('seed-from-manifest prune filters', () => {
  const keepSlugs = ['ubuntu-noble', 'brokkr-discovery'];

  describe('buildPrunableLayerFilter', () => {
    it('excludes layers referenced by deploymentLayers', () => {
      const filter = buildPrunableLayerFilter(keepSlugs);
      expect(filter).toHaveProperty('deploymentLayers', { none: {} });
    });

    it('excludes layers referenced as a base OS (Deployment.baseLayerId)', () => {
      const filter = buildPrunableLayerFilter(keepSlugs);
      expect(filter).toHaveProperty('baseDeployments', { none: {} });
    });

    it('excludes layers referenced as a rescue OS (Deployment.rescueLayerId)', () => {
      const filter = buildPrunableLayerFilter(keepSlugs);
      expect(filter).toHaveProperty('rescueDeployments', { none: {} });
    });

    it('excludes layers chosen as a server live OS (Server.liveLayerId)', () => {
      const filter = buildPrunableLayerFilter(keepSlugs);
      expect(filter).toHaveProperty('liveServers', { none: {} });
    });

    it('excludes layers chosen as a zone live OS (Zone.liveLayerId)', () => {
      const filter = buildPrunableLayerFilter(keepSlugs);
      expect(filter).toHaveProperty('liveZones', { none: {} });
    });

    it('excludes layers chosen as the platform live OS (PlatformSettings.defaultLiveLayerId)', () => {
      const filter = buildPrunableLayerFilter(keepSlugs);
      expect(filter).toHaveProperty('livePlatformDefaults', { none: {} });
    });

    it('filters out keepSlugs', () => {
      const filter = buildPrunableLayerFilter(keepSlugs);
      expect(filter.slug).toEqual({ notIn: keepSlugs });
    });

    it('requires all six relation guards (AND semantics)', () => {
      const filter = buildPrunableLayerFilter(keepSlugs);
      expect(Object.keys(filter)).toEqual(
        expect.arrayContaining([
          'slug',
          'deploymentLayers',
          'baseDeployments',
          'rescueDeployments',
          'liveServers',
          'liveZones',
          'livePlatformDefaults',
        ]),
      );
      expect(filter).not.toHaveProperty('OR');
    });
  });

  describe('buildReferencedLayerFilter', () => {
    it('returns exact OR-semantics shape with all six relation branches', () => {
      expect(buildReferencedLayerFilter(keepSlugs)).toEqual({
        slug: { notIn: keepSlugs },
        OR: [
          { deploymentLayers: { some: {} } },
          { baseDeployments: { some: {} } },
          { rescueDeployments: { some: {} } },
          { liveServers: { some: {} } },
          { liveZones: { some: {} } },
          { livePlatformDefaults: { some: {} } },
        ],
      });
    });
  });

  describe('layer list relation coverage', () => {
    const guarded = Object.keys(buildPrunableLayerFilter([])).filter((key) => key !== 'slug');

    it('guards or explicitly leaves unguarded every list relation on Layer', () => {
      expect(layerListRelationsInSchema().sort()).toEqual([...guarded, ...UNGUARDED_LAYER_LIST_RELATIONS].sort());
    });

    it('names exactly the guarded relations in the referenced-layer OR', () => {
      const named = (buildReferencedLayerFilter([]).OR ?? []).flatMap((branch) => Object.keys(branch));
      expect(named.sort()).toEqual([...guarded].sort());
    });
  });
});
