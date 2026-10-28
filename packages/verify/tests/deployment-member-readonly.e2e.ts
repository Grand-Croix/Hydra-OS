// Proves: a member with read-only deployment permissions can view deployments but not power, rescue, reprovision or rename them.
// Setup: a fresh owner's org with SQL-seeded deployments and a teammate on a read-only custom role.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { callsTo, createSshKey, recordDeploymentActions, runInDeploymentLab } from '../support/deployments.js';
import { addTeammate, createCustomRole, createTeam, signInToApp, statusOf } from '../support/team.js';

const READ_ONLY = ['deployment:read', 'deployment-project:read', 'device:read'];

test(
  'a member without deployment write permissions can view deployments but cannot power, rescue or reprovision them',
  { timeout: 420_000 },
  async ({ app, agent, screen, browser }) => {
    const team = await createTeam('deployment-reader');
    const role = await createCustomRole(team.owner.api, 'deployment-reader', READ_ONLY);
    const teammate = await addTeammate(team, role.id);

    await runInDeploymentLab(
      { user: team.owner.user, api: team.owner.api, organization: team.organization },
      async (lab) => {
        const sshKeyId = await createSshKey(team.owner.api);
        const calls = await recordDeploymentActions(browser);
        await signInToApp(app, screen, teammate.user.email, secrets.get('test-password'));

        await app.open('/deployments');
        await expect(screen.getByRole('link', { name: lab.powered.nickname })).toBeVisible({ timeout: 30_000 });
        await expect(screen.getByRole('button', { name: /^Default Project/ })).toBeVisible();
        await agent.assert('The deployments page lists the organization deployments for this member.');

        await app.open(`/deployments/${lab.powered.id}`);
        await expect(screen.getByText(lab.powered.nickname, { exact: true }).first()).toBeVisible({ timeout: 30_000 });
        const deploymentMain = screen.getByRole('main');
        await expect(deploymentMain.getByRole('link', { name: 'Reprovision', exact: true })).toHaveCount(0);
        await expect(deploymentMain.getByRole('link', { name: 'Rescue Mode', exact: true })).toHaveCount(0);
        await expect(deploymentMain.getByRole('link', { name: 'Power Control', exact: true })).toHaveCount(0);
        await expect(deploymentMain.getByRole('link', { name: 'Settings', exact: true })).toHaveCount(0);
        await agent.assert(
          'The deployment page shows its details but offers no reprovision, power, rescue or settings action.',
        );

        expect(
          await statusOf(teammate.api, 'PATCH', `/api/v1/deployments/${lab.powered.id}/power-control`, {
            operation: 'off',
          }),
        ).toBe(403);
        expect(await statusOf(teammate.api, 'PATCH', `/api/v1/deployments/${lab.powered.id}/power-cycle`, {})).toBe(
          403,
        );
        expect(
          await statusOf(teammate.api, 'POST', `/api/v1/deployments/${lab.powered.id}/rescue-mode/activate`, {}),
        ).toBe(403);
        expect(
          await statusOf(teammate.api, 'POST', `/api/v1/deployments/${lab.powered.id}/rescue-mode/deactivate`, {}),
        ).toBe(403);
        expect(
          await statusOf(teammate.api, 'PATCH', `/api/v1/deployments/${lab.powered.id}/reprovision`, {
            deploymentName: lab.powered.nickname,
            operatingSystem: 'debian-12',
            sshKeyIds: [sshKeyId],
            diskLayouts: [
              {
                group: 'VERIFY_SSD_40GB',
                config: 'lvm',
                format: 'ext4',
                mountpoint: '/',
                diskType: 'ssd',
                disks: ['sda'],
                wipe: true,
              },
            ],
          }),
        ).toBe(403);
        expect(
          await statusOf(teammate.api, 'PATCH', `/api/v1/deployments/${lab.powered.id}`, { name: 'renamed' }),
        ).toBe(403);
        expect(callsTo(calls, '/power-control')).toEqual([]);
      },
    );
  },
);
