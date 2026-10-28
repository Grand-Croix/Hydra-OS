import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardHeader, CardTitle } from '@repo/ui/components/card';
import { FormInput } from '@repo/ui/form/form-input';
import { FormTextarea } from '@repo/ui/form/form-textarea';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useForm } from 'react-hook-form';
import { tsr } from '~/lib/api';
import { type ManufacturerFormData, manufacturerFormSchema } from './-manufacturer-form';

export const Route = createFileRoute('/_app/manufacturers/create')({
  staticData: { breadcrumb: 'Create' },
  component: CreateManufacturerPage,
});

export function CreateManufacturerPage() {
  useDocumentTitle('Create Manufacturer');
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { mutateAsync: createManufacturer, isPending } = tsr.createManufacturer.useMutation({
    meta: { successMessage: 'Manufacturer created' },
  });

  const { control, handleSubmit } = useForm<ManufacturerFormData>({
    resolver: zodResolver(manufacturerFormSchema),
    defaultValues: { name: '', slug: '', description: '' },
  });

  const onSubmit = async (data: ManufacturerFormData) => {
    await createManufacturer({
      body: { name: data.name, slug: data.slug || null, description: data.description || null },
    });
    await queryClient.invalidateQueries({ queryKey: ['manufacturers'] });
    navigate({ to: '/manufacturers' });
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Manufacturer Details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <FormInput control={control} name="name" label="Name" />
            <FormInput
              control={control}
              name="slug"
              label="Slug"
              description="Leave blank to derive it from the name."
            />
            <FormTextarea control={control} name="description" label="Description" />
          </CardContent>
        </Card>

        <div className="flex gap-2">
          <Button type="submit" disabled={isPending}>
            {isPending ? 'Creating...' : 'Create Manufacturer'}
          </Button>
          <Button type="button" variant="outline" onClick={() => navigate({ to: '/manufacturers' })}>
            Cancel
          </Button>
        </div>
      </form>
    </div>
  );
}
