// Proves a plaintext secret the server will never reshow survives a navigation attempt: a browser
// history router is used so the beforeunload listener the guard relies on is really registered, and
// the page mirrors the zone-create callers that dismiss and navigate in one handler.
import {
  createBrowserHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  useNavigate,
} from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useGuardOneTimeSecret } from '../use-guard-one-time-secret';

const SECRET = 'brk_live_notshownagain';
const confirmLeave = vi.fn(() => true);
let initialSecret: string | null = null;
let dismissNavigatesAway = false;

function SecretPage() {
  const [secret, setSecret] = useState(initialSecret);
  const navigate = useNavigate();
  const { dismiss, onOpenChange } = useGuardOneTimeSecret(secret !== null, () => {
    setSecret(null);
    if (dismissNavigatesAway) void navigate({ to: '/elsewhere' });
  });

  return (
    <div>
      <p>{secret ?? 'secret page'}</p>
      <button onClick={dismiss}>Done</button>
      <button onClick={() => setSecret(SECRET)}>Mint</button>
      <button onClick={() => onOpenChange(false, { reason: 'escape-key' })}>Escape</button>
    </div>
  );
}

function renderApp() {
  const rootRoute = createRootRoute({ component: Outlet });
  const routeTree = rootRoute.addChildren([
    createRoute({ getParentRoute: () => rootRoute, path: '/', component: SecretPage }),
    createRoute({ getParentRoute: () => rootRoute, path: '/elsewhere', component: () => <p>elsewhere</p> }),
  ]);
  const router = createRouter({ routeTree, history: createBrowserHistory() });
  render(<RouterProvider router={router} />);
  return router;
}

function unloadIsPrompted() {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

let router: ReturnType<typeof renderApp> | undefined;

beforeEach(() => {
  initialSecret = null;
  dismissNavigatesAway = false;
  confirmLeave.mockReset().mockReturnValue(true);
  vi.stubGlobal('confirm', confirmLeave);
  window.history.replaceState(null, '', '/');
});

afterEach(() => {
  cleanup();
  router?.history.destroy();
  router = undefined;
  vi.unstubAllGlobals();
});

describe('useGuardOneTimeSecret', () => {
  it('leaves a page carrying no secret alone', async () => {
    router = renderApp();
    await screen.findByText('secret page');

    expect(unloadIsPrompted()).toBe(false);
    await router.navigate({ to: '/elsewhere' });

    expect(await screen.findByText('elsewhere')).toBeInTheDocument();
    expect(confirmLeave).not.toHaveBeenCalled();
  });

  it('arms the browser unload prompt while the secret is on screen', async () => {
    initialSecret = SECRET;
    router = renderApp();
    await screen.findByText(SECRET);

    expect(unloadIsPrompted()).toBe(true);
  });

  it('keeps the user on the page when they decline to lose the secret', async () => {
    initialSecret = SECRET;
    confirmLeave.mockReturnValue(false);
    router = renderApp();
    await screen.findByText(SECRET);

    void router.navigate({ to: '/elsewhere' });

    await waitFor(() =>
      expect(confirmLeave).toHaveBeenCalledWith('This secret will not be shown again. Leave anyway?'),
    );
    expect(screen.getByText(SECRET)).toBeInTheDocument();
    expect(screen.queryByText('elsewhere')).toBeNull();
  });

  it('leaves once the user accepts that the secret is gone', async () => {
    initialSecret = SECRET;
    router = renderApp();
    await screen.findByText(SECRET);

    await router.navigate({ to: '/elsewhere' });

    expect(await screen.findByText('elsewhere')).toBeInTheDocument();
    expect(confirmLeave).toHaveBeenCalledTimes(1);
  });

  it('does not re-ask a caller that dismisses and navigates in the same handler', async () => {
    initialSecret = SECRET;
    dismissNavigatesAway = true;
    router = renderApp();
    await screen.findByText(SECRET);

    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    expect(await screen.findByText('elsewhere')).toBeInTheDocument();
    expect(confirmLeave).not.toHaveBeenCalled();
  });

  it('disarms once the secret is dismissed', async () => {
    initialSecret = SECRET;
    router = renderApp();
    await screen.findByText(SECRET);

    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await screen.findByText('secret page');

    expect(unloadIsPrompted()).toBe(false);
    await router.navigate({ to: '/elsewhere' });

    expect(await screen.findByText('elsewhere')).toBeInTheDocument();
    expect(confirmLeave).not.toHaveBeenCalled();
  });

  it('re-arms for the next secret the same page shows', async () => {
    initialSecret = SECRET;
    router = renderApp();
    await screen.findByText(SECRET);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await screen.findByText('secret page');

    fireEvent.click(screen.getByRole('button', { name: 'Mint' }));
    await screen.findByText(SECRET);

    expect(unloadIsPrompted()).toBe(true);
    await router.navigate({ to: '/elsewhere' });

    expect(confirmLeave).toHaveBeenCalledTimes(1);
  });

  it('ignores a dismissal the user did not ask for', async () => {
    initialSecret = SECRET;
    router = renderApp();
    await screen.findByText(SECRET);

    fireEvent.click(screen.getByRole('button', { name: 'Escape' }));

    expect(screen.getByText(SECRET)).toBeInTheDocument();
    expect(unloadIsPrompted()).toBe(true);
  });
});
