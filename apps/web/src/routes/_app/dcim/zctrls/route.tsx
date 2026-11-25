import { createFileRoute, Outlet } from '@tanstack/react-router';

export const Route = createFileRoute('/_app/dcim/zctrls')({
  staticData: { breadcrumb: 'Zone Controllers' },
  component: Outlet,
});
