import { zodResolver } from '@hookform/resolvers/zod';
import type { CircuitTermination, CircuitTerminationSide } from '@repo/api-client';
import { Button } from '@repo/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@repo/ui/components/dialog';
import { FormInput } from '@repo/ui/form/form-input';
import { FormNumberInput } from '@repo/ui/form/form-number-input';
import { FormSelect } from '@repo/ui/form/form-select';
import { FormSubmitButton } from '@repo/ui/form/form-submit-button';
import { FormTextarea } from '@repo/ui/form/form-textarea';
import { useNavigate } from '@tanstack/react-router';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { ProviderNetworkCombobox, ZoneCombobox } from '~/components/fk-comboboxes';
import { CircuitOverview } from '../-overview';
import { useRefreshCircuits } from '../../-use-circuit';

const ENDS_AT_OPTIONS = [
  { value: 'zone', label: 'Zone' },
  { value: 'providerNetwork', label: 'Provider network' },
];

const terminationFormSchema = z
  .object({
    endsAt: z.enum(['zone', 'providerNetwork']),
    zoneId: z.string(),
    providerNetworkId: z.string(),
    portSpeed: z.number().int().positive('Port speed must be greater than zero').optional(),
    upstreamSpeed: z.number().int().positive('Upstream speed must be greater than zero').optional(),
    xconnectId: z.string(),
    description: z.string(),
  })
  .refine((data) => data.endsAt !== 'zone' || data.zoneId, { message: 'Select a zone', path: ['zoneId'] })
  .refine((data) => data.endsAt !== 'providerNetwork' || data.providerNetworkId, {
    message: 'Select a provider network',
    path: ['providerNetworkId'],
  })
  .refine((data) => !data.portSpeed || !data.upstreamSpeed || data.upstreamSpeed <= data.portSpeed, {
    message: 'Upstream speed cannot exceed port speed',
    path: ['upstreamSpeed'],
  });
type TerminationFormData = z.infer<typeof terminationFormSchema>;

function formValues(side: CircuitTerminationSide, termination?: CircuitTermination): TerminationFormData {
  return {
    endsAt: termination?.providerNetworkId || (!termination?.zoneId && side === 'Z') ? 'providerNetwork' : 'zone',
    zoneId: termination?.zoneId ?? '',
    providerNetworkId: termination?.providerNetworkId ?? '',
    portSpeed: termination?.portSpeed ?? undefined,
    upstreamSpeed: termination?.upstreamSpeed ?? undefined,
    xconnectId: termination?.xconnectId ?? '',
    description: termination?.description ?? '',
  };
}

function toTerminationBody(data: TerminationFormData) {
  return {
    zoneId: data.endsAt === 'zone' && data.zoneId ? data.zoneId : null,
    providerNetworkId: data.endsAt === 'providerNetwork' && data.providerNetworkId ? data.providerNetworkId : null,
    portSpeed: data.portSpeed ?? null,
    upstreamSpeed: data.upstreamSpeed ?? null,
    xconnectId: data.xconnectId || null,
    description: data.description || null,
  };
}

/** `close` returns to the circuit page; `finish` also refetches the circuit after a write. */
export function useTerminationDialogNavigation(circuitId: string) {
  const navigate = useNavigate();
  const refresh = useRefreshCircuits();
  const close = () => navigate({ to: '/circuits/circuits/$circuitId', params: { circuitId } });
  const finish = async () => {
    await refresh();
    await close();
  };
  return { close, finish };
}

interface TerminationDialogProps {
  circuitId: string;
  side: CircuitTerminationSide;
  termination?: CircuitTermination;
  title: string;
  submitLabel: string;
  pending: boolean;
  onSubmit: (body: ReturnType<typeof toTerminationBody>) => Promise<unknown>;
}

/** The circuit overview stays rendered behind the dialog so both termination cards remain visible. */
export function TerminationDialog({
  circuitId,
  side,
  termination,
  title,
  submitLabel,
  pending,
  onSubmit,
}: TerminationDialogProps) {
  const { close } = useTerminationDialogNavigation(circuitId);
  const { control, handleSubmit } = useForm<TerminationFormData>({
    resolver: zodResolver(terminationFormSchema),
    defaultValues: formValues(side, termination),
  });
  const endsAt = useWatch({ control, name: 'endsAt' });

  return (
    <>
      <CircuitOverview />
      <Dialog open onOpenChange={(open) => !open && close()}>
        <DialogContent className="sm:max-w-[560px]">
          <form onSubmit={handleSubmit((data) => onSubmit(toTerminationBody(data)))}>
            <DialogHeader>
              <DialogTitle>{title}</DialogTitle>
              <DialogDescription>
                Side {side} ends in a zone, or on a provider network when it ends off-site.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 py-4 sm:grid-cols-2">
              <FormSelect control={control} name="endsAt" label="Ends at" options={ENDS_AT_OPTIONS} />
              {endsAt === 'zone' ? (
                <ZoneCombobox
                  control={control}
                  name="zoneId"
                  seedOption={
                    termination?.zone ? { value: termination.zone.id, label: termination.zone.name } : undefined
                  }
                />
              ) : (
                <ProviderNetworkCombobox
                  control={control}
                  name="providerNetworkId"
                  seedOption={
                    termination?.providerNetwork
                      ? { value: termination.providerNetwork.id, label: termination.providerNetwork.name }
                      : undefined
                  }
                />
              )}
              <FormNumberInput control={control} name="portSpeed" label="Port speed" description="In Kbps" />
              <FormNumberInput control={control} name="upstreamSpeed" label="Upstream speed" description="In Kbps" />
              <FormInput control={control} name="xconnectId" label="Cross-connect ID" className="sm:col-span-2" />
              <FormTextarea control={control} name="description" label="Description" className="sm:col-span-2" />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={close} disabled={pending}>
                Cancel
              </Button>
              <FormSubmitButton pending={pending}>{submitLabel}</FormSubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
