// Proves: a deployment moves to another project from its details panel and lands there in both the page and the API.
// Setup: a fresh org with a default project holding two deployments and a spare project with one.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { signIn } from '../support/auth.js';
import { listProjects, readDeployment, withDeploymentLab } from '../support/deployments.js';

test(
  'a deployment can be moved to another project from its details panel',
  { timeout: 300_000 },
  async ({ app, agent, screen, browser }) => {
    await withDeploymentLab(async (lab) => {
      await signIn(app, screen, lab.user.email, secrets.get('test-password'));
      await expect(browser).toHaveURL(/\/deployments\/?$/, { timeout: 30_000 });

      const row = screen.getByRole('row').filter({ hasText: lab.powered.nickname });
      await row.getByRole('cell', { name: lab.powered.ipv4, exact: false }).tap();
      const panel = screen.getByRole('dialog', lab.powered.nickname);
      await expect(panel).toBeVisible({ timeout: 30_000 });
      await panel.getByRole('link', { name: 'Move Deployment' }).tap();

      const moveDialog = screen.getByRole('dialog', { name: 'Move Deployment' });
      await expect(moveDialog).toBeVisible({ timeout: 30_000 });
      await agent.assert(
        'The move dialog names this deployment and the project it currently belongs to, and asks for a destination project.',
      );
      await moveDialog.getByRole('combobox', { name: 'Destination Project' }).tap();
      await screen.getByRole('option', { name: new RegExp(`^${lab.spareProject.name}`) }).tap();
      await moveDialog.getByRole('button', { name: 'Move Deployment', exact: true }).tap();
      await expect(screen.getByText('Deployment moved successfully')).toBeVisible({ timeout: 30_000 });

      expect((await readDeployment(lab.api, lab.powered.id)).project.name).toBe(lab.spareProject.name);
      const projects = await listProjects(lab.api);
      expect(projects.find((project) => project.name === lab.spareProject.name)?.deployments.map((d) => d.id)).toEqual(
        expect.arrayContaining([lab.powered.id, lab.rescuing.id]),
      );
      expect(
        projects.find((project) => project.name === lab.defaultProject.name)?.deployments.map((d) => d.id),
      ).not.toContain(lab.powered.id);

      await app.open('/deployments');
      await screen.getByRole('button', { name: new RegExp(`^${lab.spareProject.name}`) }).tap();
      await expect(screen.getByRole('link', { name: lab.powered.nickname })).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByText('2 deployments')).toBeVisible();
    });
  },
);
