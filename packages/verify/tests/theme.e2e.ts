// Proves: picking a theme mode and color restyles the app at once and the choice survives a reload.
// Setup: creates a fresh user with its own organization each run; the theme lives in browser storage.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { backgroundLightness, createMember, documentTheme } from '../support/account.js';
import { signIn } from '../support/auth.js';
import { expectAppShell } from '../support/organizations.js';

test('a theme change applies at once and survives a reload', { timeout: 240_000 }, async ({ app, screen, browser }) => {
  const { user } = await createMember('theme');
  await signIn(app, screen, user.email, secrets.get('test-password'));
  await expectAppShell(screen);
  await app.open('/account/theme');
  await expect(screen.getByRole('button', 'Dark')).toHaveAttribute('aria-pressed', 'true');
  expect(await documentTheme(browser)).toEqual({ mode: 'dark', color: 'violet' });

  await screen.getByRole('button', 'Light').tap();
  await screen.getByRole('button', 'Green').tap();
  expect(await documentTheme(browser)).toEqual({ mode: 'light', color: 'green' });
  expect(await backgroundLightness(browser)).toBeGreaterThan(0.8);

  await browser.reload();
  await expect(screen.getByRole('button', 'Light')).toHaveAttribute('aria-pressed', 'true');
  await expect(screen.getByRole('button', 'Green')).toHaveAttribute('aria-pressed', 'true');
  expect(await documentTheme(browser)).toEqual({ mode: 'light', color: 'green' });
});
