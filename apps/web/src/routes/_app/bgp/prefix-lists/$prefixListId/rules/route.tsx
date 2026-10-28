import { Outlet, createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/_app/bgp/prefix-lists/$prefixListId/rules')({
  staticData: { breadcrumb: 'Rules' },
  component: Outlet,
});
