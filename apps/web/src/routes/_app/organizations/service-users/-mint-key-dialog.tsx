import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import {
  API_KEY_MAX_EXPIRES_IN_DAYS,
  API_KEY_MIN_EXPIRES_IN_DAYS,
  ApiKeyNameSchema,
  SERVICE_USER_EMPTY_PERMISSIONS_MESSAGE,
  type ServiceUser,
} from '@repo/api-client';
import { FormPermissionSelector } from '@repo/domain-ui/form/form-permission-selector';
import { useGuardOneTimeSecret } from '@repo/domain-ui/hooks/use-guard-one-time-secret';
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
import { FormSubmitButton } from '@repo/ui/form/form-submit-button';
import { useCopyToClipboard } from '@repo/ui/hooks/use-copy-to-clipboard';
import { unwrapErrorMessage } from '@repo/utils';
import { tsr } from '~/lib/api';
import { useGrantableKeyPermissions } from './-use-grantable-key-permissions';

const DAY_MILLISECONDS = 24 * 60 * 60 * 1000;
const EXPIRY_MESSAGE = `Expiration must be between ${API_KEY_MIN_EXPIRES_IN_DAYS} and ${API_KEY_MAX_EXPIRES_IN_DAYS} whole days`;

const mintKeyFormSchema = z.object({
  name: ApiKeyNameSchema,
  expiresInDays: z
    .string()
    .trim()
    .refine(
      (value) =>
        /^\d+$/.test(value) &&
        parseInt(value, 10) >= API_KEY_MIN_EXPIRES_IN_DAYS &&
        parseInt(value, 10) <= API_KEY_MAX_EXPIRES_IN_DAYS,
      EXPIRY_MESSAGE,
    ),
  permissions: z.array(z.string()).min(1, SERVICE_USER_EMPTY_PERMISSIONS_MESSAGE),
});
type MintKeyFormValues = z.infer<typeof mintKeyFormSchema>;

interface MintServiceUserApiKeyDialogProps {
  serviceUser: ServiceUser;
  onClose: () => void;
}

export function MintServiceUserApiKeyDialog({ serviceUser, onClose }: MintServiceUserApiKeyDialogProps) {
  const [mintedKey, setMintedKey] = useState<string | null>(null);

  if (mintedKey !== null) {
    return <MintedKeyDialog serviceUserName={serviceUser.name} mintedKey={mintedKey} onClose={onClose} />;
  }
  return <MintKeyFormDialog serviceUser={serviceUser} onClose={onClose} onMinted={setMintedKey} />;
}

function MintKeyFormDialog({
  serviceUser,
  onClose,
  onMinted,
}: MintServiceUserApiKeyDialogProps & { onMinted: (key: string) => void }) {
  const queryClient = useQueryClient();
  const { grantablePermissions, isPermissionCatalogAuthoritative, catalogFailed } =
    useGrantableKeyPermissions(serviceUser);

  const [error, setError] = useState<string>();
  const { mutateAsync: mintKey, isPending } = tsr.mintServiceUserApiKey.useMutation({ meta: { silent: true } });
  const form = useForm<MintKeyFormValues>({
    resolver: zodResolver(mintKeyFormSchema),
    defaultValues: { name: '', expiresInDays: '', permissions: [] },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    setError(undefined);
    try {
      const response = await mintKey({
        params: { serviceUserId: serviceUser.id },
        body: {
          name: values.name,
          expiresIn: parseInt(values.expiresInDays, 10) * DAY_MILLISECONDS,
          permissions: values.permissions,
        },
      });
      onMinted(response.body.key);
    } catch (mintError) {
      setError(unwrapErrorMessage(mintError, 'Failed to mint API key'));
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ['service-users'] });
  });

  return (
    <Dialog open={true} onOpenChange={(open) => !open && !isPending && onClose()}>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Mint API Key for {serviceUser.name}</DialogTitle>
          <DialogDescription>
            The key acts as this service user and only gets the permissions you select. You can grant a permission only
            when you hold it, the service user&apos;s role holds it, and it can be delegated to an API key.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto py-4">
            <FormInput
              control={form.control}
              name="name"
              label="Name"
              placeholder="e.g. ci-pipeline-key"
              maxLength={32}
              autoFocus
            />
            <FormInput
              control={form.control}
              name="expiresInDays"
              label="Expiration (days)"
              type="number"
              min={API_KEY_MIN_EXPIRES_IN_DAYS}
              max={API_KEY_MAX_EXPIRES_IN_DAYS}
              placeholder="90"
              description={`Required. Between ${API_KEY_MIN_EXPIRES_IN_DAYS} and ${API_KEY_MAX_EXPIRES_IN_DAYS} whole days.`}
            />
            <FormPermissionSelector
              control={form.control}
              name="permissions"
              label="Permissions"
              permissions={grantablePermissions}
              isPermissionCatalogAuthoritative={isPermissionCatalogAuthoritative}
              description="Required. The key only gets the permissions you select."
              emptyMessage="You have no permissions to grant that this service user's role also holds."
            />
            {catalogFailed && (
              <p className="text-destructive text-sm">
                Could not load the permission catalog. You cannot mint a key until it loads.
              </p>
            )}
            {error && <p className="text-destructive text-sm">{error}</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose} disabled={isPending}>
              Cancel
            </Button>
            <FormSubmitButton pending={isPending} disabled={!isPermissionCatalogAuthoritative}>
              Mint API Key
            </FormSubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function MintedKeyDialog({
  serviceUserName,
  mintedKey,
  onClose,
}: {
  serviceUserName: string;
  mintedKey: string;
  onClose: () => void;
}) {
  const { copy, copied, reset } = useCopyToClipboard();
  const { dismiss, onOpenChange } = useGuardOneTimeSecret(true, () => {
    reset();
    onClose();
  });

  return (
    <Dialog open={true} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>API Key Minted</DialogTitle>
          <DialogDescription>
            Copy the key for {serviceUserName} now. You won&apos;t be able to see it again after closing this dialog.
          </DialogDescription>
        </DialogHeader>
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>This is the only time you&apos;ll see this key.</AlertTitle>
          <AlertDescription>Store it securely. It cannot be retrieved again.</AlertDescription>
        </Alert>
        <div className="flex items-center gap-2">
          <code className="bg-muted flex-1 overflow-x-auto rounded-md p-3 text-sm break-all">{mintedKey}</code>
          <Button
            variant="outline"
            size="icon"
            onClick={() => void copy(mintedKey)}
            className="shrink-0"
            aria-label="Copy API key"
          >
            {copied ? <Check className="text-status-online h-4 w-4" /> : <Copy className="h-4 w-4" />}
          </Button>
        </div>
        <p className="text-muted-foreground text-sm">
          Use the <code className="bg-muted rounded px-1 text-xs">x-api-key</code> header to authenticate API requests.
        </p>
        <DialogFooter>
          <Button onClick={dismiss}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
