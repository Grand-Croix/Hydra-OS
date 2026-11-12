import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@repo/ui/components/alert-dialog';
import { Button } from '@repo/ui/components/button';
import { Skeleton } from '@repo/ui/components/skeleton';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect } from 'react';
import { useIsInstanceOperator } from '~/hooks/use-is-instance-operator';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/dcim/regions/$regionId/delete')({
  staticData: { breadcrumb: 'Delete' },
  component: DeleteRegionRoute,
});

export function DeleteRegionRoute() {
  const { regionId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { isInstanceOperator, isPending: isCapabilityPending } = useIsInstanceOperator();
  const { data } = tsr.getRegion.useQuery({
    queryKey: ['region', regionId],
    queryData: { params: { id: regionId } },
  });
  const region = data?.status === 200 ? data.body : null;
  useDocumentTitle(region ? `Delete ${region.name}` : 'Delete Region');

  const { mutateAsync: deleteRegion, isPending } = tsr.deleteRegion.useMutation({
    meta: { successMessage: 'Region deleted' },
  });

  const onClose = () => navigate({ to: '/dcim/regions/$regionId', params: { regionId } });

  useEffect(() => {
    if (!isCapabilityPending && !isInstanceOperator) navigate({ to: '/dcim/regions/$regionId', params: { regionId } });
  }, [isCapabilityPending, isInstanceOperator, navigate, regionId]);

  if (isCapabilityPending || !isInstanceOperator) return <Skeleton className="h-64" />;

  const onDelete = async () => {
    await deleteRegion({ params: { id: regionId }, body: {} });
    await queryClient.invalidateQueries({ queryKey: ['regions'] });
    navigate({ to: '/dcim/regions' });
  };

  return (
    <AlertDialog open={true} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent className="sm:max-w-[425px]">
        <AlertDialogHeader>
          <AlertDialogTitle>Delete region{region ? `: ${region.name}` : ''}</AlertDialogTitle>
          <AlertDialogDescription>
            Delete <strong>{region?.name}</strong>? A region with assigned zones cannot be deleted. This action cannot
            be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
          <Button variant="destructive" onClick={onDelete} disabled={isPending || !region}>
            {isPending ? 'Deleting...' : 'Delete Region'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
