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
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/manufacturers/$manufacturerId/delete')({
  staticData: { breadcrumb: 'Delete' },
  component: DeleteManufacturerRoute,
});

export function DeleteManufacturerRoute() {
  const { manufacturerId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data } = tsr.getManufacturer.useQuery({
    queryKey: ['manufacturer', manufacturerId],
    queryData: { params: { id: manufacturerId } },
  });
  const manufacturer = data?.status === 200 ? data.body : null;
  useDocumentTitle(manufacturer ? `Delete ${manufacturer.name}` : 'Delete Manufacturer');

  const { mutateAsync: deleteManufacturer, isPending } = tsr.deleteManufacturer.useMutation({
    meta: { successMessage: 'Manufacturer deleted' },
  });

  const blockingModels = manufacturer?.deviceModelCount ?? 0;

  const onClose = () => navigate({ to: '/manufacturers/$manufacturerId', params: { manufacturerId } });

  const onDelete = async () => {
    await deleteManufacturer({ params: { id: manufacturerId }, body: {} });
    await queryClient.invalidateQueries({ queryKey: ['manufacturers'] });
    navigate({ to: '/manufacturers' });
  };

  return (
    <AlertDialog open={true} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent className="sm:max-w-[425px]">
        <AlertDialogHeader>
          <AlertDialogTitle>Delete manufacturer{manufacturer ? `: ${manufacturer.name}` : ''}</AlertDialogTitle>
          <AlertDialogDescription>
            {blockingModels > 0 ? (
              <>
                <strong>{manufacturer?.name}</strong> still makes {blockingModels} device model
                {blockingModels === 1 ? '' : 's'}. Delete them or move them to another manufacturer first.
              </>
            ) : (
              <>
                Delete <strong>{manufacturer?.name}</strong>? This action cannot be undone.
              </>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
          <Button variant="destructive" onClick={onDelete} disabled={isPending || !manufacturer || blockingModels > 0}>
            {isPending ? 'Deleting...' : 'Delete Manufacturer'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
