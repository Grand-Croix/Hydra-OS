import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { CORE_STEP_IDS, CORE_STEP_SPECS, PUBLIC_STEP_SPECS, StepSpecSchema } from './index';

const WithSchemaSchema = z.object({
  properties: z.record(z.object({ title: z.string().optional(), description: z.string().optional() })),
});

describe('public step catalog', () => {
  it('lists every core id once', () => {
    const ids = PUBLIC_STEP_SPECS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of CORE_STEP_IDS) expect(ids).toContain(id);
  });

  it('parses every spec', () => {
    for (const spec of PUBLIC_STEP_SPECS) expect(StepSpecSchema.safeParse(spec).success).toBe(true);
  });

  it('keeps the thirteen plan-engine steps', () => {
    expect(CORE_STEP_IDS).toEqual(
      expect.arrayContaining([
        'provision',
        'reprovision',
        'power-cycle',
        'end-rental',
        'verify-os',
        'verify-layers',
        'verify-disk',
        'rescue-activate',
        'rescue-deactivate',
        'verify-cloud-init',
        'provision-ipxe-custom',
        'spoke-failover',
        'spoke-resume',
      ]),
    );
  });

  it('marks the device steps', () => {
    const provision = PUBLIC_STEP_SPECS.find((s) => s.id === 'provision');
    const suite = PUBLIC_STEP_SPECS.find((s) => s.id === 'suite.run');
    expect(provision?.requires.device).toBe(true);
    expect(suite?.requires.device).toBe(false);
  });

  it('marks the steps that call the control-center api', () => {
    const lab = PUBLIC_STEP_SPECS.filter((s) => s.requires.lab).map((s) => s.id);
    expect(lab).toEqual(['spoke-failover', 'spoke-resume', 'lab.request', 'lab.wait-run', 'lab.poll']);
  });

  it('gives every with property a title and a description', () => {
    const bare = PUBLIC_STEP_SPECS.flatMap((spec) =>
      Object.entries(WithSchemaSchema.parse(spec.withSchema).properties)
        .filter(([, prop]) => !prop.title || !prop.description)
        .map(([key]) => `${spec.id}.${key}`),
    );
    expect(bare).toEqual([]);
  });

  it('derives a closed with schema that carries no $schema keyword', () => {
    for (const spec of PUBLIC_STEP_SPECS) {
      expect(spec.withSchema, spec.id).toMatchObject({ type: 'object', additionalProperties: false });
      expect(spec.withSchema, spec.id).not.toHaveProperty('$schema');
    }
  });

  it('parses a with through the same declaration its withSchema comes from', () => {
    const osCycle = CORE_STEP_SPECS['os-cycle'];
    expect(osCycle.withSchema).toMatchObject({ required: ['osSlugs'] });
    expect(osCycle.with.safeParse({ osSlugs: ['ubuntu-24.04'] }).success).toBe(true);
    expect(osCycle.with.safeParse({ osSlugs: [] }).success).toBe(false);
    expect(osCycle.with.safeParse({ osSlugs: ['ubuntu-24.04'], extra: 1 }).success).toBe(false);
  });

  it('declares an empty output schema on a step that produces no outputs', () => {
    const provision = PUBLIC_STEP_SPECS.find((s) => s.id === 'provision');
    expect(provision?.outputSchema).toEqual({
      type: 'object',
      additionalProperties: false,
      properties: {},
      required: [],
    });
  });
});
