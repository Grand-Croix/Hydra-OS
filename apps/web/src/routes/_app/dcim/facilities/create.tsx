import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardHeader, CardTitle } from '@repo/ui/components/card';
import { Skeleton } from '@repo/ui/components/skeleton';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { useIsInstanceOperator } from '~/hooks/use-is-instance-operator';
import { tsr } from '~/lib/api';
import { EMPTY_FACILITY_FORM, facilityFormSchema, toFacilityBody, type FacilityFormData } from './-facility-form';
import { FacilityFormFields } from './-facility-form-fields';

export const Route = createFileRoute('/_app/dcim/facilities/create')({
  staticData: { breadcrumb: 'Create' },
  component: CreateFacilityPage,
});

function CreateFacilityPage() {
  useDocumentTitle('Create Facility');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { isInstanceOperator, isPending: isCapabilityPending } = useIsInstanceOperator();

  const { mutateAsync: createFacility, isPending } = tsr.createFacility.useMutation({
    meta: { successMessage: 'Facility created' },
  });

  const { control, handleSubmit } = useForm<FacilityFormData>({
    resolver: zodResolver(facilityFormSchema),
    defaultValues: EMPTY_FACILITY_FORM,
  });

  useEffect(() => {
    if (!isCapabilityPending && !isInstanceOperator) navigate({ to: '/dcim/facilities' });
  }, [isCapabilityPending, isInstanceOperator, navigate]);

  if (isCapabilityPending || !isInstanceOperator) return <Skeleton className="h-64" />;

  const onSubmit = async (data: FacilityFormData) => {
    const response = await createFacility({ body: toFacilityBody(data) });
    await queryClient.invalidateQueries({ queryKey: ['facilities'] });
    if (response.status === 201) {
      navigate({ to: '/dcim/facilities/$facilityId', params: { facilityId: response.body.id } });
      return;
    }
    navigate({ to: '/dcim/facilities' });
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Facility Details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <FacilityFormFields control={control} />
          </CardContent>
        </Card>

        <div className="flex gap-2">
          <Button type="submit" disabled={isPending}>
            {isPending ? 'Creating...' : 'Create Facility'}
          </Button>
          <Button type="button" variant="outline" onClick={() => navigate({ to: '/dcim/facilities' })}>
            Cancel
          </Button>
        </div>
      </form>
    </div>
  );
}
