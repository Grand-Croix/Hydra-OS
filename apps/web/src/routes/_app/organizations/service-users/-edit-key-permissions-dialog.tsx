import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';

import {
  type PermissionDefinition,
  SERVICE_USER_EMPTY_PERMISSIONS_MESSAGE,
  type ServiceUser,
  type ServiceUserApiKey,
} from '@repo/api-client';
import { FormPermissionSelector } from '@repo/domain-ui/form/form-permission-selector';
import { Button } from '@repo/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@repo/ui/components/dialog';
import { FormSubmitButton } from '@repo/ui/form/form-submit-button';
import { unwrapErrorMessage } from '@repo/utils';
import { tsr } from '~/lib/api';
import { useGrantableKeyPermissions } from './-use-grantable-key-permissions';

const editPermissionsFormSchema = z.object({
  permissions: z.array(z.string()).min(1, SERVICE_USER_EMPTY_PERMISSIONS_MESSAGE),
});
type EditPermissionsFormValues = z.infer<typeof editPermissionsFormSchema>;

type UpdateKey = ReturnType<typeof tsr.updateApiKey.useMutation>['mutateAsync'];

interface EditServiceUserKeyPermissionsDialogProps {
  serviceUser: ServiceUser;
  apiKey: ServiceUserApiKey;
  onClose: () => void;
}

export function EditServiceUserKeyPermissionsDialog({
  serviceUser,
  apiKey,
  onClose,
}: EditServiceUserKeyPermissionsDialogProps) {
  const { grantablePermissions, catalogReady, isPermissionCatalogAuthoritative, catalogFailed } =
    useGrantableKeyPermissions(serviceUser);
  const { mutateAsync: updateKey, isPending } = tsr.updateApiKey.useMutation({ meta: { silent: true } });
  const label = apiKey.name || 'Unnamed Key';

  return (
    <Dialog open={true} onOpenChange={(open) => !open && !isPending && onClose()}>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Edit permissions for {label}</DialogTitle>
          <DialogDescription>
            Changes apply to {serviceUser.name}&apos;s key immediately and the key value stays the same. You can grant a
            permission only when you hold it, the service user&apos;s role holds it, and it can be delegated to an API
            key.
          </DialogDescription>
        </DialogHeader>
        {catalogReady ? (
          <EditPermissionsForm
            serviceUser={serviceUser}
            apiKey={apiKey}
            selectable={grantablePermissions}
            isPermissionCatalogAuthoritative={isPermissionCatalogAuthoritative}
            updateKey={updateKey}
            isPending={isPending}
            onClose={onClose}
          />
        ) : (
          <>
            <p className={catalogFailed ? 'text-destructive text-sm' : 'text-muted-foreground text-sm'}>
              {catalogFailed
                ? 'Could not load the permission catalog. You cannot edit this key until it loads.'
                : 'Loading permissions…'}
            </p>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={onClose}>
                Cancel
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function EditPermissionsForm({
  serviceUser,
  apiKey,
  selectable,
  isPermissionCatalogAuthoritative,
  updateKey,
  isPending,
  onClose,
}: EditServiceUserKeyPermissionsDialogProps & {
  selectable: PermissionDefinition[];
  isPermissionCatalogAuthoritative: boolean;
  updateKey: UpdateKey;
  isPending: boolean;
}) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string>();

  const selectableKeys = new Set(selectable.map(({ resource, action }) => `${resource}:${action}`));
  const current = apiKey.permissions;
  const defaultPermissions = current === null ? [...selectableKeys] : current.filter((key) => selectableKeys.has(key));
  const dropped = current === null ? [] : current.filter((key) => !selectableKeys.has(key));

  const form = useForm<EditPermissionsFormValues>({
    resolver: zodResolver(editPermissionsFormSchema),
    defaultValues: { permissions: defaultPermissions },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    setError(undefined);
    try {
      await updateKey({ params: { apiKeyId: apiKey.id }, body: { permissions: values.permissions } });
    } catch (updateError) {
      setError(unwrapErrorMessage(updateError, 'Failed to update API key permissions'));
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ['service-users'] });
    toast.success(`Permissions updated for ${apiKey.name || 'Unnamed Key'}`);
    onClose();
  });

  return (
    <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto py-4">
        {current === null && (
          <p className="text-muted-foreground text-sm">
            This key inherits {serviceUser.role}&apos;s live permissions. Saving gives it the explicit list below.
          </p>
        )}
        {dropped.length > 0 && (
          <p className="text-sm text-amber-600">
            You cannot keep {dropped.length} of this key&apos;s permissions ({dropped.join(', ')}) because you do not
            hold them, the role no longer holds them, or they cannot be delegated. Saving removes them.
          </p>
        )}
        <FormPermissionSelector
          control={form.control}
          name="permissions"
          label="Permissions"
          permissions={selectable}
          isPermissionCatalogAuthoritative={isPermissionCatalogAuthoritative}
          description="Required. The key only gets the permissions you select."
          emptyMessage="You have no permissions to grant that this service user's role also holds."
        />
        {error && <p className="text-destructive text-sm">{error}</p>}
      </div>
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onClose} disabled={isPending}>
          Cancel
        </Button>
        <FormSubmitButton pending={isPending} disabled={!isPermissionCatalogAuthoritative}>
          Save permissions
        </FormSubmitButton>
      </DialogFooter>
    </form>
  );
}
