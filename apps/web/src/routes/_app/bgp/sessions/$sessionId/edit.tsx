import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, getRouteApi, useNavigate, useRouter } from '@tanstack/react-router';
import { useForm } from 'react-hook-form';
import { tsr } from '~/lib/api';
import { sessionFormSchema, sessionFormValues, toSessionBody, type SessionFormData } from '../-session-form';
import { SessionFormFields } from '../-session-form-fields';

const parentRoute = getRouteApi('/_app/bgp/sessions/$sessionId');

export const Route = createFileRoute('/_app/bgp/sessions/$sessionId/edit')({
  staticData: { breadcrumb: 'Edit' },
  component: EditBgpSessionPage,
});

function EditBgpSessionPage() {
  const { sessionId } = Route.useParams();
  const session = parentRoute.useLoaderData();
  const navigate = useNavigate();
  const router = useRouter();
  const queryClient = useQueryClient();

  const updateMutation = tsr.updateBgpSession.useMutation({ meta: { successMessage: 'BGP session updated' } });

  const { control, handleSubmit } = useForm<SessionFormData>({
    resolver: zodResolver(sessionFormSchema),
    defaultValues: sessionFormValues(session),
  });

  const goBack = () => navigate({ to: '/bgp/sessions/$sessionId', params: { sessionId } });

  const onSubmit = async (formData: SessionFormData) => {
    await updateMutation.mutateAsync({ params: { id: sessionId }, body: toSessionBody(formData) });
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['bgp-sessions'] }),
      queryClient.invalidateQueries({ queryKey: ['bgp-session', sessionId] }),
      queryClient.invalidateQueries({ queryKey: ['circuit'] }),
      queryClient.invalidateQueries({ queryKey: ['circuits'] }),
      router.invalidate(),
    ]);
    goBack();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Edit BGP Session</CardTitle>
        <CardDescription>Update details for {session.name}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <SessionFormFields control={control} session={session} />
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
