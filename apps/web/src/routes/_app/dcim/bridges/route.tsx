import { createFileRoute, Outlet } from '@tanstack/react-router';

export const Route = createFileRoute('/_app/dcim/bridges')({
  staticData: { breadcrumb: 'Bridges' },
  component: Outlet,
});
