import { zodResolver } from '@hookform/resolvers/zod';
import { IpStatusSchema } from '@repo/api-client';
import { Button } from '@repo/ui/components/button';
import { Popover, PopoverContent, PopoverTrigger } from '@repo/ui/components/popover';
import { FormInput } from '@repo/ui/form/form-input';
import { FormSelect } from '@repo/ui/form/form-select';
import { unwrapErrorMessage } from '@repo/utils';
import { useEffect, useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { VrfCombobox } from '~/components/fk-comboboxes';
import { tsr } from '~/lib/api';

const addIpSchema = z.object({
  address: z
    .string()
    .trim()
    .min(1, 'Address is required')
    // Accept a bare IP (v4/v6) or CIDR notation; the column is Postgres inet.
    .refine(
      (v) => z.string().ip().or(z.string().cidr()).safeParse(v).success,
      'Enter a valid IP or CIDR (e.g. 10.0.0.5 or 10.0.0.5/24)',
    ),
  status: IpStatusSchema,
  vrfId: z.string(),
});
type AddIpFormData = z.infer<typeof addIpSchema>;

interface AddIpFormProps {
  interfaceId: string;
  /** Runs after the address is created; the owner refetches whatever shows the interface's IPs. */
  onAssigned: () => Promise<unknown> | void;
}

export function AddIpForm({ interfaceId, onAssigned }: AddIpFormProps) {
  const { data: vrfsData } = tsr.listVrfs.useQuery({
    queryKey: ['vrfs', 'ip-assign'],
    queryData: { query: { pageSize: 2 } },
  });

  const createMutation = tsr.createIpAddress.useMutation();

  const { control, handleSubmit, reset, setValue } = useForm<AddIpFormData>({
    resolver: zodResolver(addIpSchema),
    defaultValues: { address: '', status: 'ACTIVE', vrfId: '' },
  });

  // when the org has exactly one VRF, preselect it instead of "None"
  const soleVrf = vrfsData?.status === 200 && vrfsData.body.meta.totalItems === 1 ? vrfsData.body.data[0] : null;
  const soleVrfId = soleVrf?.id ?? null;
  useEffect(() => {
    if (soleVrfId) setValue('vrfId', soleVrfId);
  }, [soleVrfId, setValue]);

  const [submitError, setSubmitError] = useState<string | null>(null);

  const onSubmit = async (form: AddIpFormData) => {
    setSubmitError(null);
    let result;
    try {
      result = await createMutation.mutateAsync({
        body: {
          address: form.address,
          status: form.status,
          vrfId: form.vrfId || undefined,
          interfaceId,
        },
      });
    } catch (error) {
      setSubmitError(unwrapErrorMessage(error, 'Failed to assign IP address'));
      return;
    }
    // ts-rest resolves contract error statuses instead of throwing, so a non-201 is a failed create.
    if (result.status !== 201) {
      setSubmitError(unwrapErrorMessage(result, 'Failed to assign IP address'));
      return;
    }
    reset({ address: '', status: 'ACTIVE', vrfId: soleVrfId ?? '' });
    await onAssigned();
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-3">
      {submitError && <p className="text-destructive text-sm">{submitError}</p>}
      <FormInput control={control} name="address" label="Address (CIDR)" placeholder="10.0.0.5/24" />
      <FormSelect
        control={control}
        name="status"
        label="Status"
        options={IpStatusSchema.options.map((s) => ({ label: s, value: s }))}
      />
      <VrfCombobox
        control={control}
        name="vrfId"
        noneLabel="None"
        seedOption={soleVrf ? { value: soleVrf.id, label: soleVrf.name } : undefined}
      />
      <Button type="submit" size="sm" disabled={createMutation.isPending}>
        {createMutation.isPending ? 'Assigning...' : 'Assign IP'}
      </Button>
    </form>
  );
}

/** `AddIpForm` in a popover opened by `children`; closes once the owner has refetched. */
export function AddIpPopover({
  interfaceId,
  onAssigned,
  note,
  children,
}: AddIpFormProps & { note?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="end" className="w-72">
        {note ? <p className="text-muted-foreground mb-2 text-xs">{note}</p> : null}
        <AddIpForm
          interfaceId={interfaceId}
          onAssigned={async () => {
            await onAssigned();
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
