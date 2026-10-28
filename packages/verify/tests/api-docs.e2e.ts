// Proves: the Swagger UI and ReDoc API references load and list the API's endpoints.
// Setup: none; both pages are public.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';

const ENDPOINT = 'Get current authenticated user';

test('swagger and redoc load the api reference', { timeout: 180_000 }, async ({ app, agent, screen }) => {
  await app.open('/api/swagger');
  await expect(screen.getByText(ENDPOINT).first()).toBeVisible({ timeout: 30_000 });
  await agent.assert('The page is Swagger UI showing API endpoints grouped into sections.');

  await app.open('/api/redoc');
  await expect(screen.getByRole('heading', ENDPOINT, { exact: false })).toBeVisible({ timeout: 30_000 });
  await agent.assert('The page is a ReDoc API reference with a menu of endpoints beside their documentation.');
});
