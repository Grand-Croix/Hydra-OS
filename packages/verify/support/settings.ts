import type { Screen } from 'e2e';
import { z } from 'zod';
import type { AuthApi } from './auth.js';
import { parseResponse } from './organizations.js';

const SettingsBody = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string().nullable(),
  country: z.string().nullable(),
});

export type OrganizationSettings = z.infer<typeof SettingsBody>;

export async function organizationSettings(api: AuthApi): Promise<OrganizationSettings> {
  const response = await api.request('GET', '/api/v1/organizations/active');
  return parseResponse(response, 200, SettingsBody, 'reading the organization settings');
}

export async function setOrganizationSettings(
  api: AuthApi,
  changes: Partial<Pick<OrganizationSettings, 'name' | 'email' | 'country'>>,
): Promise<OrganizationSettings> {
  const response = await api.request('PATCH', '/api/v1/organizations', changes);
  return parseResponse(response, 200, SettingsBody, 'updating the organization settings');
}

export function countryTrigger(screen: Screen) {
  return screen.getByRole('combobox', 'Country');
}

export async function saveChanges(screen: Screen): Promise<void> {
  await screen.getByRole('button', 'Save Changes').tap();
}
