import { IpStatusSchema, type IpAddressRead } from '@repo/api-client';
import { z } from 'zod';

export const ipAddressFormSchema = z.object({
  address: z.string().trim().min(1, 'Address is required'),
  status: IpStatusSchema,
  dnsName: z.string(),
  vrfId: z.string(),
  deviceId: z.string(),
  interfaceId: z.string(),
  natInsideId: z.string(),
});

export type IpAddressFormData = z.infer<typeof ipAddressFormSchema>;

export function ipAddressFormValues(ipAddress?: IpAddressRead, vrfId?: string): IpAddressFormData {
  return {
    address: ipAddress?.address ?? '',
    status: ipAddress?.status ?? 'ACTIVE',
    dnsName: ipAddress?.dnsName ?? '',
    vrfId: ipAddress?.vrfId ?? vrfId ?? '',
    deviceId: ipAddress?.interface?.device.id ?? '',
    interfaceId: ipAddress?.interfaceId ?? '',
    natInsideId: ipAddress?.natInsideId ?? '',
  };
}

export function toCreateIpAddressBody(data: IpAddressFormData) {
  return {
    address: data.address,
    status: data.status,
    dnsName: data.dnsName || undefined,
    vrfId: data.vrfId || null,
    interfaceId: data.interfaceId || undefined,
    natInsideId: data.natInsideId || undefined,
  };
}

export function toUpdateIpAddressBody(data: IpAddressFormData) {
  return {
    status: data.status,
    dnsName: data.dnsName || null,
    vrfId: data.vrfId || null,
    interfaceId: data.interfaceId || null,
    natInsideId: data.natInsideId || null,
  };
}
