// Proves: the stored deploy request carries the chosen OS, keys, layers, cloud-init and disk layout.
// Setup: a fresh organization with one SSH key and a second project; the seeded GPU server on demand.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import {
  accepted,
  addSshKey,
  cloudInitFor,
  createDeployTenant,
  createProject,
  decodedCloudInit,
  deployedNamed,
  layerOptions,
  operatingSystemWithLayers,
  provision,
  releaseDeploymentOf,
  requestFor,
  requiredDrivers,
  storedRequest,
  withServer,
} from '../support/deploy.js';
import { freshOrganizationName } from '../support/organizations.js';

test(
  'the deployment request carries the chosen os, keys, layers, cloud-init and disk layout',
  { timeout: 300_000 },
  async () => {
    const tenant = await createDeployTenant('deploy-request');
    const project = await createProject(tenant.api, 'Request Project');
    const keyName = `verify-request-${Date.now().toString(36)}`;
    const keyId = await addSshKey(tenant.api, keyName);
    const name = freshOrganizationName('request');

    await withServer(tenant.api, async (device, detail) => {
      const base = operatingSystemWithLayers(detail);
      const cuda = layerOptions(detail, base, 'gpuFramework')[0] ?? '';
      const driver = requiredDrivers(detail, base, cuda)[0] ?? layerOptions(detail, base, 'gpuDriver')[0] ?? '';
      const request = await requestFor(tenant, detail, keyName, {
        projectId: project.id,
        deploymentName: name,
        cloudInit: cloudInitFor(name),
        customizations: { gpuDriver: driver, gpuFramework: cuda, miscSoftware: ['docker'] },
      });

      const jobId = accepted(await provision(tenant.api, device.id, request));
      const created = await deployedNamed(tenant.api, name);
      expect(created.specs.operating_system).toBe(
        detail.availableBaseLayers.find((candidate) => candidate.slug === base)?.name,
      );
      expect(created.sshKeys.map((key) => key.id)).toEqual([keyId]);
      expect(created.project.id).toBe(project.id);

      const stored = await storedRequest(jobId);
      expect(stored.deploymentName).toBe(name);
      expect(stored.operatingSystemSlug).toBe(base);
      expect(stored.sshKeyIds).toEqual([keyId]);
      expect(stored.projectId).toBe(project.id);
      expect(stored.customizations).toEqual(expect.arrayContaining([driver, cuda, 'docker']));
      expect(stored.diskLayouts.map((layout) => layout.mountpoint)).toEqual(['/']);
      expect(stored.diskLayouts[0]?.disks).toEqual(detail.defaultDiskLayouts[0]?.disks);
      expect(decodedCloudInit(stored)).toEqual({ hostname: expect.any(String), runcmd: [expect.any(String)] });
      await releaseDeploymentOf(created.id);
    });
  },
);
