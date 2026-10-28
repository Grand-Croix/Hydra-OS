import { createFileRoute, Outlet } from '@tanstack/react-router';

export const Route = createFileRoute('/_app/ipam/prefixes')({
  staticData: { breadcrumb: 'Prefixes' },
  component: Outlet,
});
