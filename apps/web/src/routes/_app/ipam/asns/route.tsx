import { createFileRoute, Outlet } from '@tanstack/react-router';

export const Route = createFileRoute('/_app/ipam/asns')({
  staticData: { breadcrumb: 'ASNs' },
  component: Outlet,
});
