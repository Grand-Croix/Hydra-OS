import { createFileRoute, Outlet } from '@tanstack/react-router';

export const Route = createFileRoute('/_app/ipam/vlan-groups')({
  staticData: { breadcrumb: 'VLAN Groups' },
  component: Outlet,
});
