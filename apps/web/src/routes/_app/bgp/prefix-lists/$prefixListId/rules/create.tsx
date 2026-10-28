import { createFileRoute, getRouteApi } from '@tanstack/react-router';
import { tsr } from '~/lib/api';
import { RuleDialog, useRuleDialogNavigation } from './-rule-dialog';

const parentRoute = getRouteApi('/_app/bgp/prefix-lists/$prefixListId');

export const Route = createFileRoute('/_app/bgp/prefix-lists/$prefixListId/rules/create')({
  staticData: { breadcrumb: 'Add rule' },
  component: CreateRuleDialog,
});

function CreateRuleDialog() {
  const list = parentRoute.useLoaderData();
  const { close, refresh } = useRuleDialogNavigation(list.id);
  const { mutateAsync, isPending } = tsr.createPrefixListRule.useMutation({ meta: { successMessage: 'Rule added' } });

  return (
    <RuleDialog
      list={list}
      title="Add rule"
      submitLabel="Add Rule"
      pending={isPending}
      onSubmit={async (body) => {
        await mutateAsync({ body: { ...body, prefixListId: list.id } });
        await refresh();
        close();
      }}
    />
  );
}
