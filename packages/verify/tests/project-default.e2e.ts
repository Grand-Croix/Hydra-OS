// Proves: setting a project as the default demotes the previous default, and setting it back restores the first.
// Setup: a fresh org with two projects from the SQL-seeded deployment lab.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { signIn } from '../support/auth.js';
import { listProjects, withDeploymentLab } from '../support/deployments.js';

test(
  'setting a new default project demotes the previous default',
  { timeout: 300_000 },
  async ({ app, screen, browser }) => {
    await withDeploymentLab(async (lab) => {
      await signIn(app, screen, lab.user.email, secrets.get('test-password'));
      await expect(browser).toHaveURL(/\/deployments\/?$/, { timeout: 30_000 });

      const defaultProjectTab = screen.getByRole('button', { name: new RegExp(`^${lab.defaultProject.name}`) });
      const spareTab = screen.getByRole('button', { name: new RegExp(`^${lab.spareProject.name}`) });
      await expect(screen.getByRole('button', { name: `${lab.defaultProject.name} Default 2` })).toBeVisible({
        timeout: 30_000,
      });
      await expect(screen.getByRole('button', { name: `${lab.spareProject.name} 1` })).toBeVisible();

      await spareTab.tap();
      await screen.getByRole('button', { name: `Project actions for ${lab.spareProject.name}` }).tap();
      await screen.getByRole('menuitem', { name: 'Edit Project' }).tap();
      const editDialog = screen.getByRole('dialog', { name: 'Edit Project' });
      await expect(editDialog).toBeVisible({ timeout: 30_000 });
      const checkbox = editDialog.getByRole('checkbox', { name: 'Set as default project' });
      await expect(checkbox).not.toBeChecked();
      await checkbox.check();
      await editDialog.getByRole('button', { name: 'Save Changes', exact: true }).tap();
      await expect(screen.getByText('Project updated')).toBeVisible({ timeout: 30_000 });

      await expect(screen.getByRole('button', { name: `${lab.spareProject.name} Default 1` })).toBeVisible({
        timeout: 30_000,
      });
      await expect(screen.getByRole('button', { name: `${lab.defaultProject.name} 2` })).toBeVisible();
      const afterFirstChange = await listProjects(lab.api);
      expect(afterFirstChange.filter((project) => project.isDefault).map((project) => project.name)).toEqual([
        lab.spareProject.name,
      ]);

      await defaultProjectTab.tap();
      await screen.getByRole('button', { name: `Project actions for ${lab.defaultProject.name}` }).tap();
      await screen.getByRole('menuitem', { name: 'Edit Project' }).tap();
      const defaultEditDialog = screen.getByRole('dialog', { name: 'Edit Project' });
      const defaultCheckbox = defaultEditDialog.getByRole('checkbox', { name: 'Set as default project' });
      await expect(defaultCheckbox).not.toBeChecked();
      await defaultCheckbox.check();
      await defaultEditDialog.getByRole('button', { name: 'Save Changes', exact: true }).tap();
      await expect(screen.getByText('Project updated')).toBeVisible({ timeout: 30_000 });

      await expect(screen.getByRole('button', { name: `${lab.defaultProject.name} Default 2` })).toBeVisible({
        timeout: 30_000,
      });
      await expect(screen.getByRole('button', { name: `${lab.spareProject.name} 1` })).toBeVisible();
      const afterSecondChange = await listProjects(lab.api);
      expect(afterSecondChange.filter((project) => project.isDefault).map((project) => project.name)).toEqual([
        lab.defaultProject.name,
      ]);
    });
  },
);
