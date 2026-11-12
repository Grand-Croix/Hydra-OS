import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useForm } from 'react-hook-form';
import { tsr } from '~/lib/api';
import { sessionFormSchema, sessionFormValues, toSessionBody, type SessionFormData } from './-session-form';
import { SessionFormFields } from './-session-form-fields';

export const Route = createFileRoute('/_app/bgp/sessions/create')({
  staticData: { breadcrumb: 'Create' },
  component: CreateBgpSessionPage,
});

function CreateBgpSessionPage() {
  useDocumentTitle('Create BGP Session');
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { mutateAsync: createSession, isPending } = tsr.createBgpSession.useMutation({
    meta: { successMessage: 'BGP session created' },
  });

  const { control, handleSubmit } = useForm<SessionFormData>({
    resolver: zodResolver(sessionFormSchema),
    defaultValues: sessionFormValues(),
  });

  const onSubmit = async (data: SessionFormData) => {
    const response = await createSession({ body: toSessionBody(data) });
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['bgp-sessions'] }),
      queryClient.invalidateQueries({ queryKey: ['circuit'] }),
      queryClient.invalidateQueries({ queryKey: ['circuits'] }),
    ]);
    if (response.status === 201) {
      navigate({ to: '/bgp/sessions/$sessionId', params: { sessionId: response.body.id } });
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>BGP Session Details</CardTitle>
          <CardDescription>Local and remote side of the peering plus the policy it applies.</CardDescription>
        </CardHeader>
        <CardContent>
          <SessionFormFields control={control} />
        </CardContent>
      </Card>
      <div className="flex gap-2">
        <Button type="submit" disabled={isPending}>
          {isPending ? 'Creating...' : 'Create BGP Session'}
        </Button>
        <Button type="button" variant="outline" onClick={() => navigate({ to: '/bgp/sessions' })}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
