import {
  VLAN_VID_MAX,
  VLAN_VID_MIN,
  VLAN_VID_RANGE_MESSAGE,
  VlanGroupNameSchema,
  type VlanGroup,
} from '@repo/api-client';
import { FormInput } from '@repo/ui/form/form-input';
import { FormTextarea } from '@repo/ui/form/form-textarea';
import type { Control } from 'react-hook-form';
import { z } from 'zod';
import { ZoneCombobox } from '~/components/fk-comboboxes';

const vid = z.coerce.number().int().min(VLAN_VID_MIN, VLAN_VID_RANGE_MESSAGE).max(VLAN_VID_MAX, VLAN_VID_RANGE_MESSAGE);

export const vlanGroupFormSchema = z
  .object({
    name: VlanGroupNameSchema,
    description: z.string(),
    zoneId: z.string().uuid('Select a zone'),
    minVid: vid,
    maxVid: vid,
  })
  .refine((data) => data.minVid <= data.maxVid, {
    message: 'Min VID must be less than or equal to Max VID',
    path: ['maxVid'],
  });

export type VlanGroupFormData = z.infer<typeof vlanGroupFormSchema>;

export const emptyVlanGroupForm: VlanGroupFormData = {
  name: '',
  description: '',
  zoneId: '',
  minVid: VLAN_VID_MIN,
  maxVid: VLAN_VID_MAX,
};

export function vlanGroupFormValues(group: VlanGroup): VlanGroupFormData {
  return {
    name: group.name,
    description: group.description ?? '',
    zoneId: group.zoneId ?? '',
    minVid: group.minVid,
    maxVid: group.maxVid,
  };
}

export function VlanGroupFormFields({
  control,
  group,
  zoneDisabled,
  zoneDescription,
}: {
  control: Control<VlanGroupFormData>;
  group?: VlanGroup;
  zoneDisabled?: boolean;
  zoneDescription?: string;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <FormInput control={control} name="name" label="Name" />
      <ZoneCombobox
        control={control}
        name="zoneId"
        seedOption={group?.zone ? { value: group.zone.id, label: group.zone.name } : undefined}
        disabled={zoneDisabled}
        description={zoneDescription}
      />
      <FormInput control={control} name="minVid" label="Min VID" type="number" />
      <FormInput control={control} name="maxVid" label="Max VID" type="number" />
      <div className="sm:col-span-2">
        <FormTextarea control={control} name="description" label="Description" />
      </div>
    </div>
  );
}
