import { zodResolver } from '@hookform/resolvers/zod';
import { AllocateNextPrefixRequestSchema, PrefixStatusSchema, type AllocateNextPrefixRequest } from '@repo/api-client';
import { Button } from '@repo/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@repo/ui/components/dialog';
import { FormNumberInput } from '@repo/ui/form/form-number-input';
import { FormSelect } from '@repo/ui/form/form-select';
import { FormSubmitButton } from '@repo/ui/form/form-submit-button';
import { unwrapErrorMessage } from '@repo/utils';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { SquarePlus } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { tsr } from '~/lib/api';

const STATUS_OPTIONS = PrefixStatusSchema.options.map((status) => ({ label: status, value: status }));

export function AllocatePrefixDialog({ prefixId, prefix }: { prefixId: string; prefix: string }) {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { mutateAsync: allocate } = tsr.allocateNextPrefix.useMutation({ meta: { silent: true } });
  const parentMask = Number.parseInt(prefix.split('/')[1] ?? '0', 10);
  const { control, handleSubmit, reset, formState } = useForm<AllocateNextPrefixRequest>({
    resolver: zodResolver(AllocateNextPrefixRequestSchema),
    defaultValues: { targetMask: Math.min(parentMask + 1, prefix.includes(':') ? 128 : 32), status: 'ACTIVE' },
  });

  const onSubmit = handleSubmit(async (body) => {
    try {
      const response = await allocate({ params: { id: prefixId }, body });
      if (response.status !== 201) {
        toast.error(unwrapErrorMessage(response, 'Failed to allocate a prefix'));
        return;
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['prefixes'] }),
        queryClient.invalidateQueries({ queryKey: ['prefix', prefixId], exact: true }),
      ]);
      toast.success(`Allocated ${response.body.prefix}`);
      setOpen(false);
      reset();
      void navigate({ to: '/ipam/prefixes/$prefixId', params: { prefixId: response.body.id } });
    } catch (error) {
      toast.error(unwrapErrorMessage(error, 'Failed to allocate a prefix'));
    }
  });

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <SquarePlus className="mr-2 h-4 w-4" />
        Allocate prefix
      </Button>
      <Dialog open={open} onOpenChange={(next) => !formState.isSubmitting && setOpen(next)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Allocate next prefix</DialogTitle>
            <DialogDescription>Creates the first free child block of this size inside {prefix}.</DialogDescription>
          </DialogHeader>
          <form onSubmit={onSubmit} className="space-y-4">
            <FormNumberInput control={control} name="targetMask" label="Mask length" min={parentMask + 1} />
            <FormSelect control={control} name="status" label="Status" options={STATUS_OPTIONS} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <FormSubmitButton pending={formState.isSubmitting}>Allocate</FormSubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
