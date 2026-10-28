// Proves: the app boots and the login page renders, matching its approved screenshot (skipped in headed runs).
// Setup: none; signed-out visitor.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';

test('the login page loads and looks as approved', async ({ app, agent, screen }) => {
  await app.open('/auth/login');
  await agent.assert('A login form with email and password fields is showing.');
  if (!process.env.VERIFY_HEADED) {
    // The form pre-fills the seeded owner when the hub runs with local simulation, so the credential
    // fields differ by server configuration and carry no layout. Mask both rather than pin one.
    await expect(screen).toHaveScreenshot('login.png', {
      mask: [
        screen.getByText(/BoSS\s+AI\s+FACTORY/),
        screen.getByLabel('Email Address'),
        screen.getByLabel('Password'),
      ],
    });
  }
});
