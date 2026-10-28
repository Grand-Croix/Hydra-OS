import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { Skeleton } from '@repo/ui/components/skeleton';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { useIsInstanceOperator } from '~/hooks/use-is-instance-operator';
import { tsr } from '~/lib/api';
import {
  EMPTY_COLOCATION_FORM,
  colocationFormSchema,
  toColocationBody,
  type ColocationFormData,
} from '../../-facility-form';
import { ColocationFormFields } from '../../-facility-form-fields';

export const Route = createFileRoute('/_app/dcim/facilities/$facilityId/colocations/create')({
  staticData: { breadcrumb: 'Create' },
  component: CreateColocationPage,
});

function CreateColocationPage() {
  useDocumentTitle('Add Colocation');
  const { facilityId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { isInstanceOperator, isPending: isCapabilityPending } = useIsInstanceOperator();

  const { mutateAsync: createColocation, isPending } = tsr.createColocation.useMutation({
    meta: { successMessage: 'Colocation created' },
  });

  const { control, handleSubmit } = useForm<ColocationFormData>({
    resolver: zodResolver(colocationFormSchema),
    defaultValues: EMPTY_COLOCATION_FORM,
  });

  const goBack = () => navigate({ to: '/dcim/facilities/$facilityId/colocations', params: { facilityId } });

  useEffect(() => {
    if (!isCapabilityPending && !isInstanceOperator) {
      navigate({ to: '/dcim/facilities/$facilityId/colocations', params: { facilityId } });
    }
  }, [isCapabilityPending, isInstanceOperator, navigate, facilityId]);

  if (isCapabilityPending || !isInstanceOperator) return <Skeleton className="h-64" />;

  const onSubmit = async (data: ColocationFormData) => {
    await createColocation({ params: { facilityId }, body: toColocationBody(data) });
    await Promise.all(
      [['colocations', facilityId], ['facility', facilityId], ['facilities']].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );
    goBack();
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Colocation Details</CardTitle>
          <CardDescription>A deployed building or space inside this facility.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <ColocationFormFields control={control} />
        </CardContent>
      </Card>
      <div className="flex gap-2">
        <Button type="submit" disabled={isPending}>
          {isPending ? 'Creating...' : 'Add Colocation'}
        </Button>
        <Button type="button" variant="outline" onClick={goBack}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
