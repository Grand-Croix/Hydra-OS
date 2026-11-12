// Proves: the old prefix-list-rules pages, the list and a bookmarked rule, redirect to the prefix lists page.
// Setup: seeded owner in the supplier org; the seeded prefix list advertise-out shows the destination is the real list page.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { signInAsSupplier } from '../support/bgp.js';

test(
  'the old prefix list rules pages redirect to prefix lists',
  { timeout: 180_000 },
  async ({ app, screen, browser }) => {
    await signInAsSupplier(app, screen);
    for (const path of ['/bgp/prefix-list-rules', '/bgp/prefix-list-rules/00000000-0000-0000-0000-000000000000']) {
      await app.open(path);
      await expect(browser).toHaveURL(/\/bgp\/prefix-lists\/?$/, { timeout: 30_000 });
      await expect(screen.getByRole('heading', 'Prefix Lists')).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByText('advertise-out')).toBeVisible();
    }
  },
);
