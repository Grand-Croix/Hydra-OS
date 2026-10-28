import { createFileRoute } from '@tanstack/react-router';
import { PrefixListOverview } from './-overview';

export const Route = createFileRoute('/_app/bgp/prefix-lists/$prefixListId/')({
  component: PrefixListOverview,
});
