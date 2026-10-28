import { Outlet, createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/_app/dcim/facilities/$facilityId/colocations')({
  staticData: { breadcrumb: 'Colocations' },
  component: Outlet,
});
