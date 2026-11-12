import { resolveTrustProxyConfig } from '@repo/utils/trust-proxy';
import express from 'express';
import { describe, expect, it } from 'vitest';

describe('trust proxy setting', () => {
  it("makes Express trust exactly one hop for '1'", () => {
    const app = express();
    app.set('trust proxy', resolveTrustProxyConfig({ TRUST_PROXY: '1' }).setting);
    const trust = app.get('trust proxy fn') as (addr: string, i: number) => boolean;
    expect(trust('10.0.0.1', 0)).toBe(true);
    expect(trust('10.0.0.2', 1)).toBe(false);
  });
});
