import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { Skeleton } from '@repo/ui/components/skeleton';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate, useRouter } from '@tanstack/react-router';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { useIsInstanceOperator } from '~/hooks/use-is-instance-operator';
import { tsr } from '~/lib/api';
import { EMPTY_FACILITY_FORM, facilityFormSchema, toFacilityBody, type FacilityFormData } from '../-facility-form';
import { FacilityFormFields } from '../-facility-form-fields';

export const Route = createFileRoute('/_app/dcim/facilities/$facilityId/edit')({
  staticData: { breadcrumb: 'Edit' },
  component: EditFacilityPage,
});

function EditFacilityPage() {
  const { facilityId } = Route.useParams();
  const navigate = useNavigate();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { isInstanceOperator, isPending: isCapabilityPending } = useIsInstanceOperator();

  const { data, isPending: isLoading } = tsr.getFacility.useQuery({
    queryKey: ['facility', facilityId],
    queryData: { params: { facilityId } },
  });

  const updateMutation = tsr.updateFacility.useMutation({ meta: { successMessage: 'Facility updated' } });

  const facility = data?.status === 200 ? data.body : null;

  const { control, handleSubmit, reset } = useForm<FacilityFormData>({
    resolver: zodResolver(facilityFormSchema),
    defaultValues: EMPTY_FACILITY_FORM,
  });

  useEffect(() => {
    if (facility) {
      reset({
        name: facility.name,
        operator: facility.operator ?? '',
        website: facility.website ?? '',
        notes: facility.notes ?? '',
      });
    }
  }, [facility, reset]);

  useEffect(() => {
    if (!isCapabilityPending && !isInstanceOperator) {
      navigate({ to: '/dcim/facilities/$facilityId', params: { facilityId } });
    }
  }, [isCapabilityPending, isInstanceOperator, navigate, facilityId]);

  if (isLoading || isCapabilityPending || !isInstanceOperator) return <Skeleton className="h-64" />;
  if (!facility) return null;

  const goBack = () => navigate({ to: '/dcim/facilities/$facilityId', params: { facilityId } });

  const onSubmit = async (formData: FacilityFormData) => {
    await updateMutation.mutateAsync({ params: { facilityId }, body: toFacilityBody(formData) });
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['facilities'] }),
      queryClient.invalidateQueries({ queryKey: ['facility', facilityId] }),
    ]);
    // The Overview and Metadata tabs read the facility loader data, and that match stays mounted from edit back to
    // the Overview, so its loader does not re-run on its own.
    await router.invalidate();
    goBack();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Edit Facility</CardTitle>
        <CardDescription>Update details for {facility.name}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <FacilityFormFields control={control} />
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
