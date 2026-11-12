import { z } from 'zod';
import { DeploymentSchema } from './deployments';

/** Longest project name the API accepts; forms mirror it as the input's `maxLength`. */
export const DEPLOYMENT_PROJECT_NAME_MAX = 100;

export const DeploymentProjectNameSchema = z
  .string()
  .trim()
  .min(1, 'Project name is required')
  .max(DEPLOYMENT_PROJECT_NAME_MAX, `Project name must be at most ${DEPLOYMENT_PROJECT_NAME_MAX} characters`)
  .describe('Project name, 1–100 characters once surrounding whitespace is trimmed');

export const CreateDeploymentProjectRequestSchema = z.object({
  name: DeploymentProjectNameSchema.describe('Name for the new project (1–100 characters, trimmed)'),
});

export type CreateDeploymentProjectRequest = z.infer<typeof CreateDeploymentProjectRequestSchema>;

export const UpdateDeploymentProjectRequestSchema = z.object({
  name: DeploymentProjectNameSchema.describe('Updated project name (1–100 characters, trimmed)'),
  isDefault: z.boolean().describe('Whether to set this as the default project'),
});

export type UpdateDeploymentProjectRequest = z.infer<typeof UpdateDeploymentProjectRequestSchema>;

export const MoveDeploymentsToProjectRequestSchema = z.object({
  deploymentIds: z.array(z.string()).min(1).describe('IDs of deployments to move'),
  sourceProjectId: z.string().describe('ID of the project to move deployments from'),
});

export type MoveDeploymentsToProjectRequest = z.infer<typeof MoveDeploymentsToProjectRequestSchema>;

export const DeploymentProjectSchema = z.object({
  id: z.string().describe('Unique identifier for the project'),
  name: z.string().describe('Project name'),
  isDefault: z.boolean().describe('Whether this is the default project for the organization'),
  organizationId: z.string().describe('Organization that owns this project'),
  createdAt: z.coerce.date().describe('When the project was created'),
  updatedAt: z.coerce.date().describe('When the project was last updated'),
  deletedAt: z.coerce.date().nullable().optional().describe('When the project was soft-deleted, if applicable'),
  deployments: z.array(DeploymentSchema).describe('Deployments assigned to this project'),
});

export type DeploymentProject = z.infer<typeof DeploymentProjectSchema>;
