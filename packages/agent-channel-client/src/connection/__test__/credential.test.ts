import { describe, expect, it, vi } from 'vitest';

import { CredentialHolder, type AgentCredential } from '../credential';

describe('CredentialHolder', () => {
  it('serves the initial token', () => {
    expect(new CredentialHolder('initial').current()).toBe('initial');
  });

  it('throws when no token has been loaded', () => {
    expect(() => new CredentialHolder().current()).toThrow(/not loaded/);
  });

  it('apply swaps the token and forwards the credential to the sink', async () => {
    const sink = vi.fn(async (_c: AgentCredential) => undefined);
    const holder = new CredentialHolder('old');
    holder.persistTo(sink);

    await holder.apply({ token: 'new', expiresInS: 90 });

    expect(holder.current()).toBe('new');
    expect(sink).toHaveBeenCalledOnce();
    expect(sink).toHaveBeenCalledWith({ token: 'new', expiresInS: 90 });
  });

  it('apply keeps the new token in memory when the sink fails', async () => {
    const holder = new CredentialHolder('old');
    holder.persistTo(async () => {
      throw new Error('disk full');
    });

    await expect(holder.apply({ token: 'new', expiresInS: 90 })).rejects.toThrow('disk full');
    expect(holder.current()).toBe('new');
  });

  it('apply without a sink only updates memory', async () => {
    const holder = new CredentialHolder('old');

    await holder.apply({ token: 'new', expiresInS: 90 });

    expect(holder.current()).toBe('new');
  });
});
