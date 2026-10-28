import { createFileRoute, getRouteApi } from '@tanstack/react-router';
import { SupportContactsCard } from '~/components/support-contacts-card';

const parentRoute = getRouteApi('/_app/dcim/facilities/$facilityId/colocations/$colocationId');

export const Route = createFileRoute('/_app/dcim/facilities/$facilityId/colocations/$colocationId/contacts')({
  staticData: { breadcrumb: 'Contacts' },
  component: ColocationContacts,
});

function ColocationContacts() {
  const { contacts } = parentRoute.useLoaderData();
  return <SupportContactsCard contacts={contacts} description="Support contacts for this colocation." />;
}
