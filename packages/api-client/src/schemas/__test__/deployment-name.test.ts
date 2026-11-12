// Provision and rename both write the deployment name: blank is rejected, 100 characters is the cap once trimmed.
import { describe, expect, it } from 'vitest';
import { UpdateDeploymentRequestSchema } from '../deployments';
import { ProvisionRequestSchema } from '../inventory';

const provisionName = ProvisionRequestSchema.shape.deploymentName;
const renameName = UpdateDeploymentRequestSchema.shape.name;

describe.each([
  ['ProvisionRequestSchema.deploymentName', provisionName],
  ['UpdateDeploymentRequestSchema.name', renameName],
])('%s', (_label, schema) => {
  it('trims and accepts 100 characters', () => {
    expect(schema.parse(` ${'a'.repeat(100)} `)).toBe('a'.repeat(100));
  });

  it.each([
    ['empty', '', 'Deployment name is required'],
    ['whitespace only', '   ', 'Deployment name is required'],
    ['101 characters', 'a'.repeat(101), 'Deployment name must be at most 100 characters'],
  ])('rejects %s', (_case, name, message) => {
    expect(schema.safeParse(name).error?.issues.map((issue) => issue.message)).toEqual([message]);
  });
});
