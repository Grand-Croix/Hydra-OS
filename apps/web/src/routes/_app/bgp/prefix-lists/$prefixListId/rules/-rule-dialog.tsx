import { zodResolver } from '@hookform/resolvers/zod';
import type { PrefixList, PrefixListRule } from '@repo/api-client';
import {
  PrefixListRuleFormFields,
  prefixListRuleFormSchema,
  prefixListRuleFormValues,
  toPrefixListRuleBody,
  type PrefixListRuleFormData,
} from '@repo/domain-ui/form/prefix-list-rule-form';
import { Button } from '@repo/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@repo/ui/components/dialog';
import { FormSubmitButton } from '@repo/ui/form/form-submit-button';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useRouter } from '@tanstack/react-router';
import { useForm } from 'react-hook-form';
import { PrefixListOverview } from '../-overview';

interface RuleDialogProps {
  list: PrefixList;
  rule?: PrefixListRule;
  title: string;
  submitLabel: string;
  pending: boolean;
  onSubmit: (body: ReturnType<typeof toPrefixListRuleBody>) => Promise<unknown>;
}

/** Closes back to the list page; `refresh` also re-runs the route loader the overview reads from. */
export function useRuleDialogNavigation(prefixListId: string) {
  const navigate = useNavigate();
  const router = useRouter();
  const queryClient = useQueryClient();
  const close = () => navigate({ to: '/bgp/prefix-lists/$prefixListId', params: { prefixListId } });
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['prefix-list', prefixListId] }),
      queryClient.invalidateQueries({ queryKey: ['prefix-lists'] }),
      router.invalidate(),
    ]);
  return { close, refresh };
}

/** The overview stays rendered behind the dialog so the rules table is visible while editing. */
export function RuleDialog({ list, rule, title, submitLabel, pending, onSubmit }: RuleDialogProps) {
  const { close } = useRuleDialogNavigation(list.id);
  const { control, handleSubmit } = useForm<PrefixListRuleFormData>({
    resolver: zodResolver(prefixListRuleFormSchema(list.family)),
    defaultValues: prefixListRuleFormValues(rule),
  });

  return (
    <>
      <PrefixListOverview />
      <Dialog open onOpenChange={(open) => !open && close()}>
        <DialogContent className="sm:max-w-[560px]">
          <form onSubmit={handleSubmit((data) => onSubmit(toPrefixListRuleBody(data)))}>
            <DialogHeader>
              <DialogTitle>{title}</DialogTitle>
              <DialogDescription>
                {list.family
                  ? `Prefixes must be ${list.family}.`
                  : 'Any address family; set one on the list to enforce it.'}
              </DialogDescription>
            </DialogHeader>
            <div className="py-4">
              <PrefixListRuleFormFields control={control} />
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
