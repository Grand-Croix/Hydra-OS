import { Outlet, createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/_app/dcim/facilities')({
  staticData: { breadcrumb: 'Facilities' },
  component: Outlet,
});
