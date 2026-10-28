import { createFileRoute, Outlet } from '@tanstack/react-router';

export const Route = createFileRoute('/_app/ipam/vlans')({
  staticData: { breadcrumb: 'VLANs' },
  component: Outlet,
});
