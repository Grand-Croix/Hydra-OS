import type { DeviceCore } from '@repo/api-client';
import { deviceModelLabel } from '@repo/domain-ui/components/device-views';
import type { DeviceCoreFormValues } from '@repo/domain-ui/form/device-core-form';
import { useFormContext } from 'react-hook-form';
import { DeviceModelCombobox, ZoneCombobox } from '~/components/fk-comboboxes';

/** The model picker `DeviceEditForm` slots in; it reads the form from its provider. */
export function DeviceModelField({ seed }: { seed: DeviceCore['deviceModel'] }) {
  const { control } = useFormContext<DeviceCoreFormValues>();
  return (
    <DeviceModelCombobox
      control={control}
      name="deviceModelId"
      noneLabel="No model"
      seedOption={seed ? { value: seed.id, label: deviceModelLabel(seed) } : undefined}
    />
  );
}

/** The zone picker `DeviceEditForm` slots in; it reads the form from its provider. */
export function DeviceZoneField({ seed }: { seed: DeviceCore['zone'] }) {
  const { control } = useFormContext<DeviceCoreFormValues>();
  return (
    <ZoneCombobox
      control={control}
      name="zoneId"
      seedOption={seed ? { value: seed.id, label: seed.name } : undefined}
      description="Unrack the device before moving it to another zone."
    />
  );
}
