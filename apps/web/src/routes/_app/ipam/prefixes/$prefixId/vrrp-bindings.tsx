import { createFileRoute } from '@tanstack/react-router';
import { PrefixVrrpBindingsCard } from '~/components/prefixes/prefix-vrrp-bindings-card';
import { usePrefix } from '~/components/prefixes/use-prefix';

export const Route = createFileRoute('/_app/ipam/prefixes/$prefixId/vrrp-bindings')({
  staticData: { breadcrumb: 'VRRP bindings' },
  component: PrefixVrrpBindings,
});

function PrefixVrrpBindings() {
  const { prefixId } = Route.useParams();
  const { item: prefix } = usePrefix(prefixId);
  if (!prefix) return null;
  return <PrefixVrrpBindingsCard prefixId={prefixId} vrrpVip={prefix.vrrpVip} zoneId={prefix.zoneId} />;
}
