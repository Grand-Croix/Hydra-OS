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

export const Route = createFileRoute('/_app/dcim/facilities/$facilityId/delete')({
  staticData: { breadcrumb: 'Delete' },
  component: DeleteFacilityRoute,
});

export function DeleteFacilityRoute() {
  const { facilityId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { isInstanceOperator, isPending: isCapabilityPending } = useIsInstanceOperator();
  const { data } = tsr.getFacility.useQuery({
    queryKey: ['facility', facilityId],
    queryData: { params: { facilityId } },
  });
  const facility = data?.status === 200 ? data.body : null;
  useDocumentTitle(facility ? `Delete ${facility.name}` : 'Delete Facility');

  const { mutateAsync: deleteFacility, isPending } = tsr.deleteFacility.useMutation({
    meta: { successMessage: 'Facility deleted' },
  });

  const onClose = () => navigate({ to: '/dcim/facilities/$facilityId', params: { facilityId } });

  useEffect(() => {
    if (!isCapabilityPending && !isInstanceOperator) {
      navigate({ to: '/dcim/facilities/$facilityId', params: { facilityId } });
    }
  }, [isCapabilityPending, isInstanceOperator, navigate, facilityId]);

  if (isCapabilityPending || !isInstanceOperator) return <Skeleton className="h-64" />;

  const onDelete = async () => {
    await deleteFacility({ params: { facilityId }, body: {} });
    await queryClient.invalidateQueries({ queryKey: ['facilities'] });
    navigate({ to: '/dcim/facilities' });
  };

  return (
    <AlertDialog open={true} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent className="sm:max-w-[425px]">
        <AlertDialogHeader>
          <AlertDialogTitle>Delete facility{facility ? `: ${facility.name}` : ''}</AlertDialogTitle>
          <AlertDialogDescription>
            Delete <strong>{facility?.name}</strong>? A facility that still has colocations or contacts cannot be
            deleted.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
          <Button variant="destructive" onClick={onDelete} disabled={isPending || !facility}>
            {isPending ? 'Deleting...' : 'Delete Facility'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
