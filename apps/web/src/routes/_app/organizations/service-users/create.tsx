import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { AlertCircle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';

import { CreateServiceUserRequestSchema, type CreateServiceUserRequest } from '@repo/api-client';
import { useSession } from '@repo/auth/client';
import { Alert, AlertDescription, AlertTitle } from '@repo/ui/components/alert';
import { Button } from '@repo/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@repo/ui/components/dialog';
import { FormInput } from '@repo/ui/form/form-input';
import { FormSelect } from '@repo/ui/form/form-select';
import { FormSubmitButton } from '@repo/ui/form/form-submit-button';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { isRecord, unwrapErrorMessage } from '@repo/utils';
import { usePermissions } from '~/hooks/use-permissions';
import { tsr } from '~/lib/api';
import { assignableServiceUserRoles } from './-service-user-scope';

export const Route = createFileRoute('/_app/organizations/service-users/create')({
  staticData: { breadcrumb: 'Create Service User' },
  component: CreateServiceUserPage,
});

export function CreateServiceUserPage() {
  useDocumentTitle('Create Service User');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: session } = useSession();
  const activeOrgId =
    isRecord(session?.session) && typeof session.session.activeOrganizationId === 'string'
      ? session.session.activeOrganizationId
      : undefined;
  const { permissions, isLoading: isPermissionsLoading } = usePermissions();

  const rolesQuery = tsr.listOrganizationRoles.useQuery({
    queryKey: ['organization-roles', activeOrgId],
    enabled: !!activeOrgId,
  });
  const roles = useMemo(() => (rolesQuery.data?.status === 200 ? rolesQuery.data.body : []), [rolesQuery.data]);
  const roleOptions = useMemo(
    () => assignableServiceUserRoles(roles, permissions).map((role) => ({ label: role.name, value: role.id })),
    [roles, permissions],
  );
  const rolesLoading = rolesQuery.isLoading || isPermissionsLoading;
  const rolesFailed = rolesQuery.isError || (rolesQuery.data !== undefined && rolesQuery.data.status !== 200);

  const [submissionError, setSubmissionError] = useState<string>();
  const { mutateAsync: createServiceUser, isPending } = tsr.createServiceUser.useMutation({ meta: { silent: true } });
  const { control, handleSubmit, watch } = useForm<CreateServiceUserRequest>({
    resolver: zodResolver(CreateServiceUserRequestSchema),
    defaultValues: { name: '', roleId: '' },
  });
  const selectedRoleId = watch('roleId');

  function onClose() {
    navigate({ to: '/organizations/service-users' });
  }

  const onSubmit = handleSubmit(async (values) => {
    setSubmissionError(undefined);
    try {
      await createServiceUser({ body: values });
    } catch (error) {
      setSubmissionError(unwrapErrorMessage(error, 'Failed to create service user'));
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ['service-users'] });
    toast.success('Service user created');
    onClose();
  });

  const unavailable = !activeOrgId || rolesLoading || rolesFailed || roleOptions.length === 0;

  return (
    <Dialog open={true} onOpenChange={(open) => !open && !isPending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Create Service User</DialogTitle>
          <DialogDescription>
            A service user is a non-interactive identity for automation. It has no password, two-factor or sign-in, acts
            with the role you choose, and authenticates with API keys you mint for it afterwards.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-4">
          <FormInput control={control} name="name" label="Name" placeholder="e.g. ci-pipeline" maxLength={100} />
          <FormSelect
            control={control}
            name="roleId"
            label="Role"
            options={roleOptions}
            placeholder={
              !activeOrgId
                ? 'No organization selected'
                : rolesLoading
                  ? 'Loading roles...'
                  : roleOptions.length === 0
                    ? 'No roles available'
                    : 'Select a role'
            }
            description="Only roles whose permissions you hold yourself are offered."
            disabled={unavailable}
          />
          {rolesFailed && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertTitle>Could not load organization roles</AlertTitle>
              <AlertDescription>Refresh the page or try again in a moment.</AlertDescription>
            </Alert>
          )}
          {submissionError && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertTitle>Service user not created</AlertTitle>
              <AlertDescription>{submissionError}</AlertDescription>
            </Alert>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={isPending}>
              Cancel
            </Button>
            <FormSubmitButton pending={isPending} disabled={unavailable || !selectedRoleId}>
              Create Service User
            </FormSubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
