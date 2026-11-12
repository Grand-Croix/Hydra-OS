import { beforeEach, describe, expect, it, vi } from 'vitest';

const { resolveTxt, cancel, ResolverCtor } = vi.hoisted(() => {
  const resolveTxt = vi.fn();
  const cancel = vi.fn();
  const ResolverCtor = vi.fn(function () {
    return { resolveTxt, cancel };
  });
  return { resolveTxt, cancel, ResolverCtor };
});

vi.mock('node:dns/promises', () => ({ Resolver: ResolverCtor }));

import { DnsSsoDomainTxtResolver, SsoDomainTxtLookupError } from '../sso-domain-txt-resolver';

const dnsError = (code: string) => Object.assign(new Error(`queryTxt ${code}`), { code });

describe('DnsSsoDomainTxtResolver', () => {
  beforeEach(() => {
    resolveTxt.mockReset();
    cancel.mockReset();
    ResolverCtor.mockClear();
  });

  it('returns the TXT records unchanged, chunks included', async () => {
    resolveTxt.mockResolvedValue([['a', 'b'], ['c']]);
    await expect(new DnsSsoDomainTxtResolver().resolveTxt('_hydraos-sso.acme.com')).resolves.toEqual([['a', 'b'], ['c']]);
    expect(resolveTxt).toHaveBeenCalledWith('_hydraos-sso.acme.com');
  });

  it('uses a short single-attempt lookup timeout', async () => {
    resolveTxt.mockResolvedValue([]);
    await new DnsSsoDomainTxtResolver().resolveTxt('_hydraos-sso.acme.com');
    expect(ResolverCtor).toHaveBeenCalledWith({ timeout: 3000, tries: 1 });
  });

  it.each(['ENODATA', 'ENOTFOUND'])('reports %s as not-found', async (code) => {
    resolveTxt.mockRejectedValue(dnsError(code));
    await expect(new DnsSsoDomainTxtResolver().resolveTxt('_hydraos-sso.acme.com')).rejects.toMatchObject({
      kind: 'not-found',
    });
  });

  it.each(['ESERVFAIL', 'ETIMEOUT', 'ECONNREFUSED'])('reports %s as unavailable', async (code) => {
    resolveTxt.mockRejectedValue(dnsError(code));
    const rejection = new DnsSsoDomainTxtResolver().resolveTxt('_hydraos-sso.acme.com');
    await expect(rejection).rejects.toBeInstanceOf(SsoDomainTxtLookupError);
    await expect(rejection).rejects.toMatchObject({ kind: 'unavailable' });
  });

  it('gives up after the overall deadline and cancels the query', async () => {
    vi.useFakeTimers();
    try {
      resolveTxt.mockReturnValue(new Promise(() => {}));
      const outcome = expect(new DnsSsoDomainTxtResolver().resolveTxt('_hydraos-sso.acme.com')).rejects.toMatchObject({
        kind: 'unavailable',
      });
      await vi.advanceTimersByTimeAsync(5_001);
      await outcome;
      expect(cancel).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
