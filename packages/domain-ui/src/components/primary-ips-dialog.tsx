import type { DevicePrimaryIps, SetDevicePrimaryIpsRequest } from '@repo/api-client';
import { Button } from '@repo/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@repo/ui/components/dialog';
import { FormCombobox } from '@repo/ui/form/form-combobox';
import { FormSubmitButton } from '@repo/ui/form/form-submit-button';
import { Network } from 'lucide-react';
import { useState } from 'react';
import { useForm, type Control } from 'react-hook-form';

export interface PrimaryIpInterface {
  name: string;
  ipAddresses: { id: string; address: string; vrf?: { name: string } | null }[];
}

type FormData = Record<'primaryIp4Id' | 'primaryIp6Id' | 'oobIpId', string>;

function toFormValues(current: DevicePrimaryIps | undefined): FormData {
  return {
    primaryIp4Id: current?.primaryIp4?.id ?? '',
    primaryIp6Id: current?.primaryIp6?.id ?? '',
    oobIpId: current?.oobIp?.id ?? '',
  };
}

function IpSlotCombobox({
  control,
  name,
  label,
  interfaces,
  family,
}: {
  control: Control<FormData>;
  name: keyof FormData;
  label: string;
  interfaces: PrimaryIpInterface[];
  family?: 4 | 6;
}) {
  const options = interfaces.flatMap((iface) =>
    iface.ipAddresses
      .filter((ip) => family === undefined || ip.address.includes(':') === (family === 6))
      .map((ip) => ({
        value: ip.id,
        label: ip.address,
        description: [iface.name, ip.vrf?.name].filter(Boolean).join(' · '),
      })),
  );
  return (
    <FormCombobox
      control={control}
      name={name}
      label={label}
      options={[{ value: '', label: 'None' }, ...options]}
      placeholder="Select an address"
      emptyMessage="No matching address on this device's interfaces"
    />
  );
}

/** `onSave` resolves true when the write landed; the caller owns the request, cache update and toasts. */
export function PrimaryIpsDialog({
  interfaces,
  current,
  onSave,
}: {
  interfaces: PrimaryIpInterface[];
  current: DevicePrimaryIps | undefined;
  onSave: (body: SetDevicePrimaryIpsRequest) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const { control, handleSubmit, reset, formState } = useForm<FormData>({ values: toFormValues(current) });

  const close = () => {
    setOpen(false);
    reset(toFormValues(current));
  };

  const onSubmit = handleSubmit(async (values) => {
    const saved = await onSave({
      primaryIp4Id: values.primaryIp4Id || null,
      primaryIp6Id: values.primaryIp6Id || null,
      oobIpId: values.oobIpId || null,
    });
    if (saved) setOpen(false);
  });

  return (
    <Dialog open={open} onOpenChange={(next) => !formState.isSubmitting && (next ? setOpen(true) : close())}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Network className="size-3" />
          &nbsp;Primary IPs
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Set primary IPs</DialogTitle>
          <DialogDescription>Pick from the addresses assigned to this device&apos;s interfaces.</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-4">
          <IpSlotCombobox
            control={control}
            name="primaryIp4Id"
            label="Primary IPv4"
            interfaces={interfaces}
            family={4}
          />
          <IpSlotCombobox
            control={control}
            name="primaryIp6Id"
            label="Primary IPv6"
            interfaces={interfaces}
            family={6}
          />
          <IpSlotCombobox control={control} name="oobIpId" label="Out-of-band IP" interfaces={interfaces} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
            <FormSubmitButton pending={formState.isSubmitting}>Save</FormSubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
