import type { Browser } from '@e2e-dev/web';
import type { App, Locator, Screen } from 'e2e';
import { expect } from 'e2e';
import { z } from 'zod';
import { addTeammate, createCustomRole, createTeam, type Team, type Teammate } from './team.js';

export type DashboardRole = { team: Team; teammate: Teammate };

export function dashboardLink(screen: Screen): Locator {
  return screen.getByRole('link', 'Dashboard');
}

export function dashboardPlaceholder(screen: Screen): Locator {
  return screen.getByText('Coming soon.');
}

export async function openDashboardFromNav(app: App, screen: Screen): Promise<void> {
  await dashboardLink(screen).tap();
  await expect(dashboardPlaceholder(screen)).toBeVisible({ timeout: 30_000 });
}

export function sidebarLinkTitles(browser: Browser): Promise<string[]> {
  return browser
    .evaluate(() =>
      [...document.querySelectorAll('[data-slot="sidebar"] a')].map((link) => (link.textContent ?? '').trim()),
    )
    .then((titles) => z.array(z.string()).parse(titles));
}

export function appShellIsMounted(browser: Browser): Promise<boolean> {
  return browser
    .evaluate(() => document.querySelector('[data-slot="sidebar"]') !== null)
    .then((mounted) => z.boolean().parse(mounted));
}

// deployment-project:read is separate from deployment:read, so this role can read deployments and not projects.
export async function roleWithoutProjectAccess(label: string): Promise<DashboardRole> {
  const team = await createTeam(label);
  const role = await createCustomRole(team.owner.api, 'deployments-only', ['deployment:read']);
  return { team, teammate: await addTeammate(team, role.id) };
}
