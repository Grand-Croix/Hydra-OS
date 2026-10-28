// Proves: deleting a project needs its exact name typed, and the default, a populated and the last project are refused.
// Setup: a fresh org with two projects from the SQL-seeded lab, plus a second empty org for the last-project rule.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { createUser, signIn } from '../support/auth.js';
import {
  callStatus,
  clearDefaultFlag,
  createProject,
  listProjects,
  withDeploymentLab,
} from '../support/deployments.js';
import { createOrganization, setActiveOrganization } from '../support/organizations.js';

test(
  'deleting a project needs its exact name typed and refuses the default, a populated or the last project',
  { timeout: 300_000 },
  async ({ app, agent, screen, browser }) => {
    await withDeploymentLab(async (lab) => {
      const doomed = `verify-doomed-${Date.now().toString(36)}`;
      await createProject(lab.api, doomed);
      await signIn(app, screen, lab.user.email, secrets.get('test-password'));
      await expect(browser).toHaveURL(/\/deployments\/?$/, { timeout: 30_000 });

      await screen.getByRole('button', { name: `Project actions for ${lab.defaultProject.name}` }).tap();
      await screen.getByRole('menuitem', { name: 'Delete Project' }).tap();
      const defaultDelete = screen.getByRole('alertdialog', { name: 'Delete Project' });
      await expect(defaultDelete).toBeVisible({ timeout: 30_000 });
      await defaultDelete
        .getByRole('textbox', { name: `Type ${lab.defaultProject.name} to confirm` })
        .fill(lab.defaultProject.name);
      await defaultDelete.getByRole('button', { name: 'Delete Project', exact: true }).tap();
      await expect(screen.getByText('Default project cannot be deleted', { exact: false }).first()).toBeVisible({
        timeout: 30_000,
      });
      await agent.assert('The delete is refused because the project is the default one.');
      await defaultDelete.getByRole('button', { name: 'Cancel', exact: true }).tap();
      await expect(defaultDelete).toHaveCount(0);

      await screen.getByRole('button', { name: new RegExp(`^${lab.spareProject.name}`) }).tap();
      await screen.getByRole('button', { name: `Project actions for ${lab.spareProject.name}` }).tap();
      await screen.getByRole('menuitem', { name: 'Delete Project' }).tap();
      const populatedDelete = screen.getByRole('alertdialog', { name: 'Delete Project' });
      const confirmField = populatedDelete.getByRole('textbox', { name: `Type ${lab.spareProject.name} to confirm` });
      const confirmButton = populatedDelete.getByRole('button', { name: 'Delete Project', exact: true });
      await expect(confirmButton).toBeDisabled();
      await confirmField.fill(`${lab.spareProject.name} `);
      await expect(confirmButton).toBeDisabled();
      await confirmField.fill(lab.spareProject.name);
      await expect(confirmButton).toBeEnabled();
      await confirmButton.tap();
      await expect(
        screen.getByText('Project has deployments and cannot be deleted', { exact: false }).first(),
      ).toBeVisible({ timeout: 30_000 });
      await populatedDelete.getByRole('button', { name: 'Cancel', exact: true }).tap();
      await expect(populatedDelete).toHaveCount(0);

      await screen.getByRole('button', { name: new RegExp(`^${doomed}`) }).tap();
      await screen.getByRole('button', { name: `Project actions for ${doomed}` }).tap();
      await screen.getByRole('menuitem', { name: 'Delete Project' }).tap();
      const doomedDelete = screen.getByRole('alertdialog', { name: 'Delete Project' });
      await doomedDelete.getByRole('textbox', { name: `Type ${doomed} to confirm` }).fill(doomed);
      await doomedDelete.getByRole('button', { name: 'Delete Project', exact: true }).tap();
      await expect(screen.getByText(`Project "${doomed}" deleted`)).toBeVisible({ timeout: 30_000 });
      expect((await listProjects(lab.api)).map((project) => project.name)).not.toContain(doomed);
    });

    const { api } = await createUser();
    const emptyOrganization = await createOrganization(api, 'last-project');
    await setActiveOrganization(api, emptyOrganization.id);
    const onlyProject = (await listProjects(api))[0];
    if (!onlyProject) throw new Error('an empty organization has no project to refuse');
    await clearDefaultFlag(onlyProject.id);
    const lastProjectStatus = await callStatus(api, 'DELETE', `/api/v1/deployments/projects/${onlyProject.id}`);
    expect(lastProjectStatus).toBe(400);
    expect((await listProjects(api)).map((project) => project.id)).toEqual([onlyProject.id]);
  },
);
