import { Skeleton } from '@repo/ui/components/skeleton';

export function IpamDetailLayoutSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-10 w-64" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}
