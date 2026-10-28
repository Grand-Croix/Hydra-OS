import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@repo/ui/components/alert-dialog';
import { Button } from '@repo/ui/components/button';
import { createFileRoute, getRouteApi, notFound } from '@tanstack/react-router';
import { tsr } from '~/lib/api';
import { useRuleDialogNavigation } from '../-rule-dialog';
import { PrefixListOverview } from '../../-overview';

const parentRoute = getRouteApi('/_app/bgp/prefix-lists/$prefixListId');

export const Route = createFileRoute('/_app/bgp/prefix-lists/$prefixListId/rules/$ruleId/delete')({
  staticData: { breadcrumb: 'Delete rule' },
  component: DeleteRuleDialog,
});

function DeleteRuleDialog() {
  const { ruleId } = Route.useParams();
  const list = parentRoute.useLoaderData();
  const { close, refresh } = useRuleDialogNavigation(list.id);
  const { mutateAsync, isPending } = tsr.deletePrefixListRule.useMutation({ meta: { successMessage: 'Rule deleted' } });

  const rule = list.rules.find((candidate) => candidate.id === ruleId);
  if (!rule) throw notFound();

  const onDelete = async () => {
    await mutateAsync({ params: { id: rule.id }, body: {} });
    await refresh();
    close();
  };

  return (
    <>
      <PrefixListOverview />
      <AlertDialog open onOpenChange={(open) => !open && close()}>
        <AlertDialogContent className="sm:max-w-[425px]">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete rule {rule.sequence}</AlertDialogTitle>
            <AlertDialogDescription>
              Removing <strong>{rule.action}</strong> {rule.prefix ?? 'any'} changes the routes this list matches.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
            <Button variant="destructive" onClick={onDelete} disabled={isPending}>
              {isPending ? 'Deleting...' : 'Delete Rule'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
