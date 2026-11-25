import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { operatorOrgIdDefault, operatorOrgIdFrom } from '../operator-org-env';

const OPERATOR_ORG_ID_ENV = 'HYDRAOS_OPERATOR_ORG_ID';

describe('operatorOrgIdDefault', () => {
  beforeEach(() => {
    vi.stubEnv(OPERATOR_ORG_ID_ENV, undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('names HYDRAOS_OPERATOR_ORG_ID and no other variable', () => {
    expect(operatorOrgIdDefault().envNames).toEqual(['HYDRAOS_OPERATOR_ORG_ID']);
  });

  it('reads the trimmed value', () => {
    vi.stubEnv(OPERATOR_ORG_ID_ENV, ' org-current ');
    expect(operatorOrgIdDefault()()).toBe('org-current');
  });

  it.each([undefined, '', '   '])('is empty when the variable is %j', (blank) => {
    vi.stubEnv(OPERATOR_ORG_ID_ENV, blank);
    expect(operatorOrgIdDefault()()).toBe('');
  });
});

describe('operatorOrgIdFrom', () => {
  it('reads the trimmed value', () => {
    expect(operatorOrgIdFrom({ [OPERATOR_ORG_ID_ENV]: ' org-current ' })).toBe('org-current');
  });

  it.each([undefined, '', '   '])('is undefined when the variable is %j', (blank) => {
    expect(operatorOrgIdFrom({ [OPERATOR_ORG_ID_ENV]: blank })).toBeUndefined();
  });

  it('does not read process.env', () => {
    vi.stubEnv(OPERATOR_ORG_ID_ENV, 'org-process');
    expect(operatorOrgIdFrom({})).toBeUndefined();
    vi.unstubAllEnvs();
  });
});
