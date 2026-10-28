import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { Skeleton } from '@repo/ui/components/skeleton';
import { FormInput } from '@repo/ui/form/form-input';
import { FormTextarea } from '@repo/ui/form/form-textarea';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { tsr } from '~/lib/api';
import { type ManufacturerFormData, manufacturerFormSchema } from '../-manufacturer-form';

export const Route = createFileRoute('/_app/manufacturers/$manufacturerId/edit')({
  staticData: { breadcrumb: 'Edit' },
  component: EditManufacturerPage,
});

export function EditManufacturerPage() {
  const { manufacturerId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { data, isPending: isLoading } = tsr.getManufacturer.useQuery({
    queryKey: ['manufacturer', manufacturerId],
    queryData: { params: { id: manufacturerId } },
  });

  const updateMutation = tsr.updateManufacturer.useMutation({
    meta: { successMessage: 'Manufacturer updated' },
  });

  const manufacturer = data?.status === 200 ? data.body : null;

  const { control, handleSubmit, reset } = useForm<ManufacturerFormData>({
    resolver: zodResolver(manufacturerFormSchema),
    defaultValues: { name: '', slug: '', description: '' },
  });

  useEffect(() => {
    if (manufacturer) {
      reset({ name: manufacturer.name, slug: manufacturer.slug ?? '', description: manufacturer.description ?? '' });
    }
  }, [manufacturer, reset]);

  if (isLoading) return <Skeleton className="h-64" />;
  if (!manufacturer) return null;

  const onSubmit = async (formData: ManufacturerFormData) => {
    await updateMutation.mutateAsync({
      params: { id: manufacturerId },
      body: { name: formData.name, slug: formData.slug || null, description: formData.description || null },
    });
    await queryClient.invalidateQueries({ queryKey: ['manufacturers'] });
    await queryClient.invalidateQueries({ queryKey: ['manufacturer', manufacturerId] });
    navigate({ to: '/manufacturers/$manufacturerId', params: { manufacturerId } });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Edit Manufacturer</CardTitle>
        <CardDescription>Update details for {manufacturer.name}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <FormInput control={control} name="name" label="Name" />
          <FormInput control={control} name="slug" label="Slug" description="Leave blank to derive it from the name." />
          <FormTextarea control={control} name="description" label="Description" />
          <div className="flex gap-2 pt-2">
            <Button type="submit" disabled={updateMutation.isPending}>
              {updateMutation.isPending ? 'Saving...' : 'Save Changes'}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => navigate({ to: '/manufacturers/$manufacturerId', params: { manufacturerId } })}
            >
              Cancel
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
