import { createFileRoute } from '@tanstack/react-router';
import { CableTable } from '~/components/cables/cable-table';

export const Route = createFileRoute('/_app/dcim/connections/cables')({
  component: CableTable,
});
