import { createFileRoute, getRouteApi, notFound } from '@tanstack/react-router';
import { tsr } from '~/lib/api';
import { RuleDialog, useRuleDialogNavigation } from '../-rule-dialog';

const parentRoute = getRouteApi('/_app/bgp/prefix-lists/$prefixListId');

export const Route = createFileRoute('/_app/bgp/prefix-lists/$prefixListId/rules/$ruleId/edit')({
  staticData: { breadcrumb: 'Edit rule' },
  component: EditRuleDialog,
});

function EditRuleDialog() {
  const { ruleId } = Route.useParams();
  const list = parentRoute.useLoaderData();
  const { close, refresh } = useRuleDialogNavigation(list.id);
  const { mutateAsync, isPending } = tsr.updatePrefixListRule.useMutation({ meta: { successMessage: 'Rule updated' } });

  const rule = list.rules.find((candidate) => candidate.id === ruleId);
  if (!rule) throw notFound();

  return (
    <RuleDialog
      key={rule.id}
      list={list}
      rule={rule}
      title={`Edit rule ${rule.sequence}`}
      submitLabel="Save Changes"
      pending={isPending}
      onSubmit={async (body) => {
        await mutateAsync({ params: { id: rule.id }, body });
        await refresh();
        close();
      }}
    />
  );
}
