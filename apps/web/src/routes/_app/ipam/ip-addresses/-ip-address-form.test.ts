import { describe, expect, it } from 'vitest';
import {
  ipAddressFormValues,
  toCreateIpAddressBody,
  toUpdateIpAddressBody,
  type IpAddressFormData,
} from './-ip-address-form';

const FORM: IpAddressFormData = {
  address: '10.100.0.10/16',
  status: 'DHCP',
  dnsName: '',
  vrfId: '',
  deviceId: 'dev-1',
  interfaceId: '',
  natInsideId: '',
};

describe('ip address form mapping', () => {
  it('omits empty optional fields on create and sends a global vrf as null', () => {
    expect(toCreateIpAddressBody(FORM)).toEqual({
      address: '10.100.0.10/16',
      status: 'DHCP',
      dnsName: undefined,
      vrfId: null,
      interfaceId: undefined,
      natInsideId: undefined,
    });
  });

  it('clears emptied fields on update and never sends the address or device', () => {
    const body = toUpdateIpAddressBody({ ...FORM, interfaceId: 'if-1' });

    expect(body).toEqual({ status: 'DHCP', dnsName: null, vrfId: null, interfaceId: 'if-1', natInsideId: null });
  });

  it('prefills the vrf handed over by the prefix page', () => {
    expect(ipAddressFormValues(undefined, 'vrf-1')).toMatchObject({ vrfId: 'vrf-1', status: 'ACTIVE' });
  });
});
