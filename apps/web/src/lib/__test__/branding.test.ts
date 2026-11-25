// Proves the web branding constants come from virtual:brand (stubbed with the Hydra OS brand in vitest).
import { describe, expect, it, vi } from 'vitest';

import { hydraOsBrand } from '@repo/ui/lib/hydra-os-brand';
import { BRAND, BRAND_ASCII, BRAND_NAME, BRAND_SLUG, COMPANY_NAME } from '../branding';

describe('branding', () => {
  it('reads the name and brand module from virtual:brand', () => {
    expect(BRAND_NAME).toBe('Hydra OS');
    expect(BRAND).toBe(hydraOsBrand);
  });

  it('derives a whitespace-free lowercase slug for identifiers and file names', () => {
    expect(BRAND_SLUG).toBe('hydraos');
  });

  it('falls back to the brand name for the company name', () => {
    expect(COMPANY_NAME).toBe('Hydra OS');
  });

  it('uses the brand ascii art', () => {
    expect(BRAND_ASCII).toBe(hydraOsBrand.ascii);
  });

  it('falls back to the Hydra OS ascii art when the brand ships none', async () => {
    vi.resetModules();
    vi.doMock('virtual:brand', () => ({ default: { ...hydraOsBrand, ascii: [] }, brandName: 'Empty' }));
    const branding = await import('../branding');
    expect(branding.BRAND_NAME).toBe('Empty');
    expect(branding.BRAND_ASCII).toEqual(hydraOsBrand.ascii);
    vi.doUnmock('virtual:brand');
  });
});
