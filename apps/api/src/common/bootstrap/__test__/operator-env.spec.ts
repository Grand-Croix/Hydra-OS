import { describe, expect, it } from 'vitest';
import { operatorEmail, operatorOrgId, operatorOrgName, operatorPassword } from '../operator-env';

const READERS = [
  { read: operatorOrgId, name: 'HYDRAOS_OPERATOR_ORG_ID' },
  { read: operatorOrgName, name: 'HYDRAOS_OPERATOR_ORG_NAME' },
  { read: operatorEmail, name: 'HYDRAOS_OPERATOR_EMAIL' },
  { read: operatorPassword, name: 'HYDRAOS_OPERATOR_PASSWORD' },
];

describe.each(READERS)('$name', ({ read, name }) => {
  it('reads the trimmed value', () => {
    expect(read({ [name]: ' value ' })).toBe('value');
  });

  it.each([undefined, '', '   '])('is undefined when it is %j', (blank) => {
    expect(read({ [name]: blank })).toBeUndefined();
  });
});
