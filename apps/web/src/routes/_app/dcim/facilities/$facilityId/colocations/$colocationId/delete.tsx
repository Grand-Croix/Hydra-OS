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

export const Route = createFileRoute('/_app/dcim/facilities/$facilityId/colocations/$colocationId/delete')({
  staticData: { breadcrumb: 'Delete' },
  component: DeleteColocationRoute,
});

export function DeleteColocationRoute() {
  const { facilityId, colocationId } = Route.useParams();
  const params = { facilityId, colocationId };
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { isInstanceOperator, isPending: isCapabilityPending } = useIsInstanceOperator();
  const { data } = tsr.getColocation.useQuery({
    queryKey: ['colocation', facilityId, colocationId],
    queryData: { params },
  });
  const colocation = data?.status === 200 ? data.body : null;
  useDocumentTitle(colocation ? `Delete ${colocation.name}` : 'Delete Colocation');

  const { mutateAsync: deleteColocation, isPending } = tsr.deleteColocation.useMutation({
    meta: { successMessage: 'Colocation deleted' },
  });

  const onClose = () => navigate({ to: '/dcim/facilities/$facilityId/colocations/$colocationId', params });

  useEffect(() => {
    if (!isCapabilityPending && !isInstanceOperator) {
      navigate({ to: '/dcim/facilities/$facilityId/colocations/$colocationId', params: { facilityId, colocationId } });
    }
  }, [isCapabilityPending, isInstanceOperator, navigate, facilityId, colocationId]);

  if (isCapabilityPending || !isInstanceOperator) return <Skeleton className="h-64" />;

  const onDelete = async () => {
    await deleteColocation({ params, body: {} });
    await Promise.all(
      [['colocations', facilityId], ['facility', facilityId], ['facilities']].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );
    navigate({ to: '/dcim/facilities/$facilityId/colocations', params: { facilityId } });
  };

  return (
    <AlertDialog open={true} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent className="sm:max-w-[425px]">
        <AlertDialogHeader>
          <AlertDialogTitle>Delete colocation{colocation ? `: ${colocation.name}` : ''}</AlertDialogTitle>
          <AlertDialogDescription>
            Delete <strong>{colocation?.name}</strong>? A colocation with attached zones or contacts cannot be deleted.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
          <Button variant="destructive" onClick={onDelete} disabled={isPending || !colocation}>
            {isPending ? 'Deleting...' : 'Delete Colocation'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
