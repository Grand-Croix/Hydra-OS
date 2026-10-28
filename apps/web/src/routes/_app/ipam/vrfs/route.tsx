import { createFileRoute, Outlet } from '@tanstack/react-router';

export const Route = createFileRoute('/_app/ipam/vrfs')({
  staticData: { breadcrumb: 'VRFs' },
  component: Outlet,
});
