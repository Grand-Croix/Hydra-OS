import { DeviceStatusSchema, type DeviceCore, type DeviceCoreUpdate } from '@repo/api-client';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { Field, FieldDescription, FieldLabel } from '@repo/ui/components/field';
import { Input } from '@repo/ui/components/input';
import { FormInput } from '@repo/ui/form/form-input';
import { FormSelect } from '@repo/ui/form/form-select';
import { FormSubmitButton } from '@repo/ui/form/form-submit-button';
import { FormTextarea } from '@repo/ui/form/form-textarea';
import { Pencil } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { FormProvider, useFormContext, type UseFormReturn } from 'react-hook-form';
import { z } from 'zod';
import { deviceRoleLabel } from '../../device-role-label';
import { enumOptions } from '../../enum-options';

/** The shared device columns as form strings; an empty string clears a nullable column. */
export const deviceCoreFormSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(100),
  nickname: z.string(),
  systemSerial: z.string().max(255),
  chassisSerial: z.string().max(255),
  assetTag: z.string().max(255),
  status: z.union([DeviceStatusSchema, z.literal('')]),
  deviceModelId: z.string(),
  zoneId: z.string(),
  description: z.string().max(4000),
} satisfies Record<keyof DeviceCoreUpdate, z.ZodType>);
export type DeviceCoreFormValues = z.infer<typeof deviceCoreFormSchema>;

type DeviceCoreSource = Pick<DeviceCore, 'systemSerial' | 'chassisSerial' | 'assetTag' | 'description'> & {
  name: string;
  nickname?: string | null;
  status?: string;
  zone: { id: string } | null;
  deviceModel: { id: string } | null;
};

export function deviceCoreFormValues(device: DeviceCoreSource): DeviceCoreFormValues {
  const status = DeviceStatusSchema.safeParse(device.status?.toUpperCase());
  return {
    name: device.name,
    nickname: device.nickname ?? '',
    systemSerial: device.systemSerial ?? '',
    chassisSerial: device.chassisSerial ?? '',
    assetTag: device.assetTag ?? '',
    status: status.success ? status.data : '',
    deviceModelId: device.deviceModel?.id ?? '',
    zoneId: device.zone?.id ?? '',
    description: device.description ?? '',
  };
}

/** The update body for the shared columns; a blank status or zone is left unchanged, since neither can be cleared. */
export function deviceCoreUpdateBody(values: DeviceCoreFormValues): DeviceCoreUpdate {
  return {
    name: values.name,
    nickname: values.nickname.trim() || null,
    systemSerial: values.systemSerial.trim() || null,
    chassisSerial: values.chassisSerial.trim() || null,
    assetTag: values.assetTag.trim() || null,
    description: values.description,
    deviceModelId: values.deviceModelId || null,
    ...(values.status ? { status: values.status } : {}),
    ...(values.zoneId ? { zoneId: values.zoneId } : {}),
  };
}

const STATUS_OPTIONS = enumOptions(DeviceStatusSchema);

export const ZCTRL_NAME_READ_ONLY = "Matches the zone controller's hostname, which its presence and VRRP bindings use.";

interface DeviceCoreFieldsProps {
  /** Role label, shown read-only: a device's role is set once. */
  role: string;
  /** Shows the name read-only, with this reason under it. */
  nameReadOnly?: string;
  /** The app's searchable device-model picker bound to `deviceModelId`. */
  modelField: ReactNode;
  /** The app's zone picker bound to `zoneId`; omit when the zone is fixed. */
  zoneField?: ReactNode;
  /** False where the status is driven elsewhere, as on servers. */
  showStatus?: boolean;
  /** The role's own fields, laid out in the same two-column grid. */
  children?: ReactNode;
}

function DeviceCoreFields({
  role,
  nameReadOnly,
  modelField,
  zoneField,
  showStatus = true,
  children,
}: DeviceCoreFieldsProps) {
  const { control } = useFormContext<DeviceCoreFormValues>();
  const roleId = useId();
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormInput
          control={control}
          name="name"
          label="Name"
          readOnly={nameReadOnly !== undefined}
          description={nameReadOnly}
        />
        <FormInput control={control} name="nickname" label="Nickname" description="Shown in place of the name." />
        <FormInput control={control} name="systemSerial" label="System serial" />
        <FormInput control={control} name="chassisSerial" label="Chassis serial" />
        <FormInput control={control} name="assetTag" label="Asset tag" />
        {showStatus && <FormSelect control={control} name="status" label="Status" options={STATUS_OPTIONS} />}
        {modelField}
        {zoneField}
        <Field>
          <FieldLabel htmlFor={roleId}>Role</FieldLabel>
          <Input id={roleId} value={deviceRoleLabel(role)} readOnly disabled />
          <FieldDescription>Set once when the device is classified; it cannot change.</FieldDescription>
        </Field>
        {children}
      </div>
      <FormTextarea
        control={control}
        name="description"
        label="Description"
        description="Operator notes: what it feeds, quirks, who to call."
      />
    </>
  );
}

interface DeviceEditFormProps<T extends DeviceCoreFormValues> extends DeviceCoreFieldsProps {
  form: UseFormReturn<T>;
  title: string;
  description: string;
  pending: boolean;
  onSubmit: (values: T) => Promise<void>;
  onCancel: () => void;
}

/** The edit card every device page shares: the device fields, then the role's own fields, in one save. */
export function DeviceEditForm<T extends DeviceCoreFormValues>({
  form,
  title,
  description,
  pending,
  onSubmit,
  onCancel,
  ...fields
}: DeviceEditFormProps<T>) {
  return (
    <FormProvider {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)}>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Pencil className="h-5 w-5" />
              {title}
            </CardTitle>
            <CardDescription>{description}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <DeviceCoreFields {...fields} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={onCancel}>
                Cancel
              </Button>
              <FormSubmitButton pending={pending} control={form.control}>
                Save Changes
              </FormSubmitButton>
            </div>
          </CardContent>
        </Card>
      </form>
    </FormProvider>
  );
}
