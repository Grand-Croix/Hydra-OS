import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useForm } from 'react-hook-form';
import { tsr } from '~/lib/api';
import { prefixListFormSchema, toPrefixListBody, type PrefixListFormData } from './-prefix-list-form';
import { PrefixListFormFields } from './-prefix-list-form-fields';

export const Route = createFileRoute('/_app/bgp/prefix-lists/create')({
  staticData: { breadcrumb: 'Create' },
  component: CreatePrefixListPage,
});

function CreatePrefixListPage() {
  useDocumentTitle('Create Prefix List');
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { mutateAsync: createPrefixList, isPending } = tsr.createPrefixList.useMutation({
    meta: { successMessage: 'Prefix list created' },
  });

  const { control, handleSubmit } = useForm<PrefixListFormData>({
    resolver: zodResolver(prefixListFormSchema),
    defaultValues: { name: '', description: '', family: '' },
  });

  const onSubmit = async (data: PrefixListFormData) => {
    const response = await createPrefixList({ body: toPrefixListBody(data) });
    await queryClient.invalidateQueries({ queryKey: ['prefix-lists'] });
    if (response.status === 201) {
      navigate({ to: '/bgp/prefix-lists/$prefixListId', params: { prefixListId: response.body.id } });
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Prefix List Details</CardTitle>
          <CardDescription>Rules are added from the list page once it exists.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <PrefixListFormFields control={control} />
        </CardContent>
      </Card>
      <div className="flex gap-2">
        <Button type="submit" disabled={isPending}>
          {isPending ? 'Creating...' : 'Create Prefix List'}
        </Button>
        <Button type="button" variant="outline" onClick={() => navigate({ to: '/bgp/prefix-lists' })}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
