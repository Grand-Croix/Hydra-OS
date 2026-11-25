import { useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, KeyRound, Loader2, Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import type { ServiceUser, ServiceUserApiKey } from '@repo/api-client';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@repo/ui/components/alert-dialog';
import { Badge } from '@repo/ui/components/badge';
import { Button } from '@repo/ui/components/button';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@repo/ui/components/sheet';
import { formatShortDate, unwrapErrorMessage } from '@repo/utils';
import { tsr } from '~/lib/api';
import { EditServiceUserKeyPermissionsDialog } from './-edit-key-permissions-dialog';

interface ServiceUserApiKeysSheetProps {
  serviceUser: ServiceUser;
  canManage: boolean;
  onMint: (serviceUser: ServiceUser) => void;
  onClose: () => void;
}

export function ServiceUserApiKeysSheet({ serviceUser, canManage, onMint, onClose }: ServiceUserApiKeysSheetProps) {
  const [revokeTarget, setRevokeTarget] = useState<ServiceUserApiKey | null>(null);
  const [editTarget, setEditTarget] = useState<ServiceUserApiKey | null>(null);
  const canMint = canManage && !serviceUser.disabled;

  return (
    <>
      <Sheet open={true} onOpenChange={(open) => !open && onClose()}>
        <SheetContent side="right" className="flex w-full flex-col sm:max-w-lg">
          <SheetHeader>
            <SheetTitle className="text-xl">{serviceUser.name}</SheetTitle>
            <SheetDescription>API keys that authenticate as this service user.</SheetDescription>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Badge variant="outline">{serviceUser.role}</Badge>
              {serviceUser.disabled ? (
                <Badge variant="secondary">Disabled</Badge>
              ) : (
                <Badge variant="outline">Active</Badge>
              )}
            </div>
          </SheetHeader>

          <div className="mt-4 min-h-0 flex-1 space-y-2 overflow-y-auto">
            {serviceUser.apiKeys.length === 0 ? (
              <p className="text-muted-foreground text-sm">This service user has no active API keys.</p>
            ) : (
              serviceUser.apiKeys.map((apiKey) => (
                <ApiKeyRow
                  key={apiKey.id}
                  apiKey={apiKey}
                  canManage={canManage}
                  onEdit={() => setEditTarget(apiKey)}
                  onRevoke={() => setRevokeTarget(apiKey)}
                />
              ))
            )}
          </div>

          <SheetFooter className="mt-6 shrink-0 border-t pt-4">
            <Button variant="outline" onClick={onClose}>
              Close
            </Button>
            {canMint && (
              <Button onClick={() => onMint(serviceUser)}>
                <Plus className="mr-2 h-4 w-4" />
                Mint API Key
              </Button>
            )}
          </SheetFooter>
        </SheetContent>
      </Sheet>
      {editTarget && (
        <EditServiceUserKeyPermissionsDialog
          serviceUser={serviceUser}
          apiKey={editTarget}
          onClose={() => setEditTarget(null)}
        />
      )}
      {revokeTarget && (
        <RevokeApiKeyDialog serviceUser={serviceUser} apiKey={revokeTarget} onClose={() => setRevokeTarget(null)} />
      )}
    </>
  );
}

function ApiKeyRow({
  apiKey,
  canManage,
  onEdit,
  onRevoke,
}: {
  apiKey: ServiceUserApiKey;
  canManage: boolean;
  onEdit: () => void;
  onRevoke: () => void;
}) {
  const [showPermissions, setShowPermissions] = useState(false);
  const label = apiKey.name || 'Unnamed Key';
  const permissionCount = apiKey.permissions?.length;
  const expired = apiKey.expiresAt !== null && new Date(apiKey.expiresAt) < new Date();

  return (
    <div className="flex items-start justify-between gap-3 rounded-md border p-3">
      <div className="min-w-0 space-y-1">
        <div className="flex items-center gap-2">
          <KeyRound className="text-muted-foreground h-4 w-4 shrink-0" />
          <span className="truncate font-medium">{label}</span>
          {expired && <Badge variant="destructive">Expired</Badge>}
        </div>
        <code className="text-muted-foreground text-xs">{apiKey.start ? `${apiKey.start}...` : '—'}</code>
        <p className="text-muted-foreground text-xs">
          Created {formatShortDate(apiKey.createdAt)} · Expires{' '}
          {apiKey.expiresAt ? formatShortDate(apiKey.expiresAt) : 'never'} · Last used{' '}
          {apiKey.lastRequest ? formatShortDate(apiKey.lastRequest) : 'never'}
        </p>
        {permissionCount === undefined ? (
          <p className="text-muted-foreground text-xs">Inherits the role&apos;s live permissions</p>
        ) : (
          <>
            <button
              type="button"
              className="text-muted-foreground hover:text-foreground flex items-center gap-1 text-xs"
              aria-expanded={showPermissions}
              aria-label={`${showPermissions ? 'Hide' : 'View'} permissions of ${label}`}
              onClick={() => setShowPermissions((shown) => !shown)}
            >
              {showPermissions ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
              {permissionCount} {permissionCount === 1 ? 'permission' : 'permissions'}
            </button>
            {showPermissions && (
              <div className="flex flex-wrap gap-1 pt-1">
                {apiKey.permissions?.map((permission) => (
                  <code key={permission} className="bg-muted rounded px-1.5 py-0.5 text-xs">
                    {permission}
                  </code>
                ))}
              </div>
            )}
          </>
        )}
      </div>
      {canManage && (
        <div className="flex shrink-0 flex-col items-end gap-1">
          <Button variant="ghost" size="sm" aria-label={`Edit permissions of ${label}`} onClick={onEdit}>
            <Pencil className="mr-1 h-3 w-3" />
            Edit
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-destructive hover:text-destructive"
            aria-label={`Revoke ${label}`}
            onClick={onRevoke}
          >
            Revoke
          </Button>
        </div>
      )}
    </div>
  );
}

function RevokeApiKeyDialog({
  serviceUser,
  apiKey,
  onClose,
}: {
  serviceUser: ServiceUser;
  apiKey: ServiceUserApiKey;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string>();
  const { mutateAsync: revokeKey, isPending } = tsr.revokeServiceUserApiKey.useMutation({ meta: { silent: true } });
  const label = apiKey.name || 'Unnamed Key';

  const handleRevoke = async () => {
    setError(undefined);
    try {
      await revokeKey({ params: { serviceUserId: serviceUser.id, apiKeyId: apiKey.id }, body: {} });
    } catch (revokeError) {
      setError(unwrapErrorMessage(revokeError, 'Failed to revoke API key'));
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ['service-users'] });
    toast.success(`${label} revoked`);
    onClose();
  };

  return (
    <AlertDialog open={true} onOpenChange={(open) => !open && !isPending && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Revoke API Key</AlertDialogTitle>
          <AlertDialogDescription>
            Revoke <strong>{label}</strong> for {serviceUser.name}? Requests using this key fail immediately. This
            cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <p className="text-destructive text-sm">{error}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
          <Button variant="destructive" disabled={isPending} onClick={handleRevoke}>
            {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Revoke
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
