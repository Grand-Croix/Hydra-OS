import { createFileRoute, Outlet } from '@tanstack/react-router';

export const Route = createFileRoute('/_app/ipam/ip-ranges')({
  staticData: { breadcrumb: 'IP Ranges' },
  component: Outlet,
});
