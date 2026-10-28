import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { Skeleton } from '@repo/ui/components/skeleton';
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
} from '../../../-facility-form';
import { ColocationFormFields } from '../../../-facility-form-fields';

export const Route = createFileRoute('/_app/dcim/facilities/$facilityId/colocations/$colocationId/edit')({
  staticData: { breadcrumb: 'Edit' },
  component: EditColocationPage,
});

function EditColocationPage() {
  const { facilityId, colocationId } = Route.useParams();
  const params = { facilityId, colocationId };
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { isInstanceOperator, isPending: isCapabilityPending } = useIsInstanceOperator();

  const { data, isPending: isLoading } = tsr.getColocation.useQuery({
    queryKey: ['colocation', facilityId, colocationId],
    queryData: { params },
  });

  const updateMutation = tsr.updateColocation.useMutation({ meta: { successMessage: 'Colocation updated' } });

  const colocation = data?.status === 200 ? data.body : null;

  const { control, handleSubmit, reset } = useForm<ColocationFormData>({
    resolver: zodResolver(colocationFormSchema),
    defaultValues: EMPTY_COLOCATION_FORM,
  });

  useEffect(() => {
    if (colocation) reset({ name: colocation.name, notes: colocation.notes ?? '' });
  }, [colocation, reset]);

  const goBack = () => navigate({ to: '/dcim/facilities/$facilityId/colocations/$colocationId', params });

  useEffect(() => {
    if (!isCapabilityPending && !isInstanceOperator) {
      navigate({ to: '/dcim/facilities/$facilityId/colocations/$colocationId', params: { facilityId, colocationId } });
    }
  }, [isCapabilityPending, isInstanceOperator, navigate, facilityId, colocationId]);

  if (isLoading || isCapabilityPending || !isInstanceOperator) return <Skeleton className="h-64" />;
  if (!colocation) return null;

  const onSubmit = async (formData: ColocationFormData) => {
    await updateMutation.mutateAsync({ params, body: toColocationBody(formData) });
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['colocations', facilityId] }),
      queryClient.invalidateQueries({ queryKey: ['colocation', facilityId, colocationId] }),
    ]);
    goBack();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Edit Colocation</CardTitle>
        <CardDescription>Update details for {colocation.name}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <ColocationFormFields control={control} />
          <div className="flex gap-2 pt-2">
            <Button type="submit" disabled={updateMutation.isPending}>
              {updateMutation.isPending ? 'Saving...' : 'Save Changes'}
            </Button>
            <Button type="button" variant="outline" onClick={goBack}>
              Cancel
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
