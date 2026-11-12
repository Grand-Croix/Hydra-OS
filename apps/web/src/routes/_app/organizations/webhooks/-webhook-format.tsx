import { cn } from '@repo/ui/utils';

const EVENT_LABELS: Record<string, string> = {
  DEVICE_LISTING_UPDATED: 'Device Listing Updated',
  DEVICE_LISTING_CREATED: 'Device Listing Created',
  DEVICE_LISTING_DECOMMISSIONED: 'Device Listing Decommissioned',
  DEPLOYMENT_INTERRUPTED: 'Deployment Interrupted',
  DEPLOYMENT_INTERRUPTION_COMPLETED: 'Deployment Interruption Completed',
};

export function formatEventName(event: string) {
  return EVENT_LABELS[event] ?? event;
}

export function HttpStatusBadge({ status }: { status: number | null }) {
  if (status === null) return <span className="text-muted-foreground text-sm">—</span>;
  const variant =
    status >= 200 && status < 300 ? 'text-status-online' : status >= 400 ? 'text-red-500' : 'text-amber-500';
  return <code className={cn('text-sm font-medium', variant)}>{status}</code>;
}
