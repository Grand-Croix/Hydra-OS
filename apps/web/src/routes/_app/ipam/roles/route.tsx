import { createFileRoute, Outlet } from '@tanstack/react-router';

export const Route = createFileRoute('/_app/ipam/roles')({
  staticData: { breadcrumb: 'IPAM Roles' },
  component: Outlet,
});
