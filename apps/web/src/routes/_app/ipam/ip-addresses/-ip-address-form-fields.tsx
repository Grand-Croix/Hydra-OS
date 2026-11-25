import { IpStatusSchema, type IpAddressRead } from '@repo/api-client';
import { enumOptions } from '@repo/domain-ui/enum-options';
import { FormInput } from '@repo/ui/form/form-input';
import { FormSelect } from '@repo/ui/form/form-select';
import { useEffect, useRef } from 'react';
import { useWatch, type Control, type UseFormSetValue } from 'react-hook-form';
import {
  DeviceCombobox,
  InterfaceCombobox,
  IpAddressCombobox,
  seedOption,
  VrfCombobox,
} from '~/components/fk-comboboxes';
import type { IpAddressFormData } from './-ip-address-form';

const STATUS_OPTIONS = enumOptions(IpStatusSchema);

interface IpAddressFormFieldsProps {
  control: Control<IpAddressFormData>;
  setValue: UseFormSetValue<IpAddressFormData>;
  /** Seeds the comboboxes with the current labels so edit shows names, not ids, before the search loads. */
  ipAddress?: IpAddressRead;
}

export function IpAddressFormFields({ control, setValue, ipAddress }: IpAddressFormFieldsProps) {
  const deviceId = useWatch({ control, name: 'deviceId' });
  const previousDeviceId = useRef(deviceId);
  // Only a switch between two devices orphans the interface; the edit form's first reset fills an empty device.
  useEffect(() => {
    if (previousDeviceId.current && previousDeviceId.current !== deviceId) setValue('interfaceId', '');
    previousDeviceId.current = deviceId;
  }, [deviceId, setValue]);
  // The seed is listed whenever the fetched options lack it, so after a device switch it would sit beside the new device's interfaces.
  const savedInterface = ipAddress?.interface?.device.id === deviceId ? ipAddress?.interface : undefined;

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <FormInput
        control={control}
        name="address"
        label="Address"
        description="Host address with the subnet mask, e.g. 10.0.0.5/24."
        disabled={Boolean(ipAddress)}
      />
      <FormSelect control={control} name="status" label="Status" options={STATUS_OPTIONS} />
      <VrfCombobox
        control={control}
        name="vrfId"
        noneLabel="Global"
        seedOption={seedOption(ipAddress?.vrf)}
        description="Addresses are unique only within a VRF."
      />
      <FormInput control={control} name="dnsName" label="DNS name" placeholder="gpu-01.example.net" />
      <DeviceCombobox
        control={control}
        name="deviceId"
        noneLabel="Unassigned"
        seedOption={seedOption(ipAddress?.interface?.device)}
      />
      <InterfaceCombobox
        control={control}
        name="interfaceId"
        deviceId={deviceId || undefined}
        seedOption={seedOption(savedInterface)}
      />
      <IpAddressCombobox
        control={control}
        name="natInsideId"
        label="NAT inside"
        noneLabel="None"
        seedOption={
          ipAddress?.natInside ? { value: ipAddress.natInside.id, label: ipAddress.natInside.address } : undefined
        }
        description="The inside address this one translates to, when this is a NAT outside address."
      />
    </div>
  );
}
