import { createFileRoute, Outlet } from '@tanstack/react-router';

export const Route = createFileRoute('/_app/ipam/gateways')({
  staticData: { breadcrumb: 'Gateways' },
  component: Outlet,
});
