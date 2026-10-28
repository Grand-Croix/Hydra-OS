import { createFileRoute, Outlet } from '@tanstack/react-router';

export const Route = createFileRoute('/_app/ipam/ip-addresses')({
  staticData: { breadcrumb: 'IP Addresses' },
  component: Outlet,
});
