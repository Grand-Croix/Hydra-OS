import { createMemoryHistory, createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { handleSkippedViewTransitions } from './view-transition';

// Chrome's skip rules: a transition started while another is still capturing, or while the
// document is hidden, rejects that one's `ready` and still runs its update.
function emulateViewTransitions(doc: Document, { hidden }: { hidden: boolean }) {
  const skips: DOMException[] = [];
  let capturing: ((reason: DOMException) => void) | undefined;
  doc.startViewTransition = (callbackOptions) => {
    capturing?.(new DOMException('Transition was skipped. New ViewTransition started', 'AbortError'));
    let settled = false;
    let skip: (reason: DOMException) => void = () => undefined;
    const ready = new Promise<void>((resolve, reject) => {
      skip = (reason) => {
        if (settled) return;
        settled = true;
        skips.push(reason);
        reject(reason);
      };
      setTimeout(() => {
        settled = true;
        resolve();
      }, 50);
    });
    capturing = skip;
    if (hidden) skip(new DOMException('Document hidden', 'InvalidStateError'));
    const update = typeof callbackOptions === 'function' ? callbackOptions : callbackOptions?.update;
    const updateCallbackDone = Promise.resolve().then(() => update?.());
    return {
      ready,
      updateCallbackDone,
      finished: updateCallbackDone,
      types: new Set<string>(),
      skipTransition: () => skip(new DOMException('Transition was skipped', 'AbortError')),
    };
  };
  return skips;
}

function createTestRouter() {
  const rootRoute = createRootRoute();
  const routeTree = rootRoute.addChildren([
    createRoute({ getParentRoute: () => rootRoute, path: '/' }),
    createRoute({ getParentRoute: () => rootRoute, path: '/next' }),
  ]);
  return createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: ['/'] }),
    defaultViewTransition: true,
  });
}

const nextMacrotask = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('handleSkippedViewTransitions', () => {
  const unhandled: string[] = [];
  const recordUnhandled = (reason: unknown) => {
    unhandled.push(String(reason));
  };

  beforeEach(() => {
    unhandled.length = 0;
    process.on('unhandledRejection', recordUnhandled);
  });

  afterEach(() => {
    process.off('unhandledRejection', recordUnhandled);
    Reflect.deleteProperty(document, 'startViewTransition');
  });

  it('handles the rejection when a navigation supersedes a running transition', async () => {
    const skips = emulateViewTransitions(document, { hidden: false });
    handleSkippedViewTransitions(document);
    const router = createTestRouter();

    await router.load();
    router.history.push('/next');
    await router.load();
    await nextMacrotask();

    expect(skips.map((s) => s.name)).toEqual(['AbortError']);
    expect(unhandled).toEqual([]);
    expect(router.state.location.pathname).toBe('/next');
  });

  it('handles the rejection when the document is hidden', async () => {
    const skips = emulateViewTransitions(document, { hidden: true });
    handleSkippedViewTransitions(document);
    const router = createTestRouter();

    await router.load();
    await nextMacrotask();

    expect(skips.map((s) => s.name)).toEqual(['InvalidStateError']);
    expect(unhandled).toEqual([]);
    expect(router.state.matches.at(-1)?.fullPath).toBe('/');
  });

  it('still surfaces a failing update through finished', async () => {
    emulateViewTransitions(document, { hidden: false });
    handleSkippedViewTransitions(document);
    const failure = new Error('update failed');

    const transition = document.startViewTransition(() => Promise.reject(failure));

    await expect(transition.finished).rejects.toBe(failure);
  });
});
