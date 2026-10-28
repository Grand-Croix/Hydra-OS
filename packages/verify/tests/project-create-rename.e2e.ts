// Proves: a project can be created from the sidebar and renamed from its edit dialog.
// Setup: a fresh org with a SQL-seeded deployment lab.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { signIn } from '../support/auth.js';
import { listProjects, withDeploymentLab } from '../support/deployments.js';

test(
  'a project can be created from the sidebar and renamed from its edit dialog',
  { timeout: 300_000 },
  async ({ app, agent, screen, browser }) => {
    await withDeploymentLab(async (lab) => {
      const projectName = `verify-project-${Date.now().toString(36)}`;
      const renamed = `${projectName}-renamed`;
      await signIn(app, screen, lab.user.email, secrets.get('test-password'));
      await expect(browser).toHaveURL(/\/deployments\/?$/, { timeout: 30_000 });

      await screen.getByRole('link', { name: 'New', exact: true }).tap();
      const createDialog = screen.getByRole('dialog', { name: 'Create Deployment Project' });
      await expect(createDialog).toBeVisible({ timeout: 30_000 });
      await createDialog.getByRole('textbox', { name: 'Project Name' }).fill(projectName);
      await createDialog.getByRole('button', { name: 'Create Project', exact: true }).tap();
      await expect(screen.getByText('Project created')).toBeVisible({ timeout: 30_000 });

      const created = screen.getByRole('button', { name: new RegExp(`^${projectName}`) });
      await expect(created).toBeVisible({ timeout: 30_000 });
      await expect(created).toContainText('0');
      await agent.assert('The new project appears in the Projects sidebar with no deployments.');
      const createdId = (await listProjects(lab.api)).find((project) => project.name === projectName)?.id;
      expect(createdId).toBeDefined();

      await created.tap();
      await expect(browser).toHaveURL(new RegExp(`project=${createdId}`), { timeout: 30_000 });
      await screen.getByRole('button', { name: `Project actions for ${projectName}` }).tap();
      await screen.getByRole('menuitem', { name: 'Edit Project' }).tap();

      const editDialog = screen.getByRole('dialog', { name: 'Edit Project' });
      await expect(editDialog).toBeVisible({ timeout: 30_000 });
      await editDialog.getByRole('textbox', { name: 'Project Name' }).fill(renamed);
      await editDialog.getByRole('button', { name: 'Save Changes', exact: true }).tap();
      await expect(screen.getByText('Project updated')).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByRole('button', { name: new RegExp(`^${renamed}`) })).toBeVisible({ timeout: 30_000 });
      expect((await listProjects(lab.api)).map((project) => project.name)).toContain(renamed);
    });
  },
);
