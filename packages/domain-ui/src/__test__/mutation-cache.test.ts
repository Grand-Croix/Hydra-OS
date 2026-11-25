import { MutationObserver, QueryClient, type MutationOptions } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createToastingMutationCache, type ToastingMutationCacheOptions } from '../mutation-cache';

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock('sonner', () => ({ toast }));

function run(options: MutationOptions, cacheOptions: Partial<ToastingMutationCacheOptions> = {}) {
  const errorMessage = vi.fn((error: Error) => `extracted: ${error.message}`);
  const client = new QueryClient({
    mutationCache: createToastingMutationCache({ errorMessage, ...cacheOptions }),
  });
  const done = new MutationObserver(client, options).mutate().catch(() => undefined);
  return { done, errorMessage };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('createToastingMutationCache', () => {
  it('toasts meta.successMessage once on success', async () => {
    await run({ mutationFn: () => Promise.resolve('ok'), meta: { successMessage: 'Saved' } }).done;

    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledWith('Saved');
  });

  it('toasts nothing on success without a successMessage', async () => {
    await run({ mutationFn: () => Promise.resolve('ok') }).done;

    expect(toast.success).not.toHaveBeenCalled();
  });

  it('toasts the extracted message once on failure', async () => {
    const { done, errorMessage } = run({ mutationFn: () => Promise.reject(new Error('boom')) });
    await done;

    expect(errorMessage).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith('extracted: boom');
  });

  it('prefers meta.errorMessage over the extractor', async () => {
    const { done, errorMessage } = run({
      mutationFn: () => Promise.reject(new Error('boom')),
      meta: { errorMessage: 'Could not save' },
    });
    await done;

    expect(errorMessage).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('Could not save');
  });

  it('skips both toasts for a silent mutation but still runs onError', async () => {
    const onError = vi.fn();
    await run({ mutationFn: () => Promise.resolve('ok'), meta: { silent: true, successMessage: 'Saved' } }).done;
    const failure = new Error('boom');
    await run({ mutationFn: () => Promise.reject(failure), meta: { silent: true } }, { onError }).done;

    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(failure);
  });
});
