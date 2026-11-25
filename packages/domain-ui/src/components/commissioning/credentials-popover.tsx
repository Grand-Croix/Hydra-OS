import { Check } from 'lucide-react';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';

import { Button } from '@repo/ui/components/button';
import { Popover, PopoverContent, PopoverTrigger } from '@repo/ui/components/popover';
import { FormInput } from '@repo/ui/form/form-input';

import type { DeviceCredentials } from './model';

export const SESSION_ONLY_NOTE = 'Kept for this browser session only.';

interface CredentialsForm {
  bmcUsername: string;
  bmcPassword: string;
}

export function hasCredentials(creds: DeviceCredentials): boolean {
  return creds.bmcUsername.trim() !== '' && creds.bmcPassword.trim() !== '';
}

export function CredentialsPopover({
  subject,
  creds,
  onSave,
  open,
  onOpenChange,
  message,
}: {
  /** The device the credentials belong to, for the trigger's accessible name. */
  subject: string;
  creds: DeviceCredentials;
  onSave: (patch: CredentialsForm) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Why the popover opened on its own, for example the action that needs the credentials first. */
  message?: string;
}) {
  const saved = hasCredentials(creds);
  const { control, handleSubmit, reset } = useForm<CredentialsForm>({
    defaultValues: { bmcUsername: creds.bmcUsername, bmcPassword: creds.bmcPassword },
  });

  useEffect(() => {
    if (open) reset({ bmcUsername: creds.bmcUsername, bmcPassword: creds.bmcPassword });
  }, [open, creds.bmcUsername, creds.bmcPassword, reset]);

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs"
          aria-label={`${saved ? 'Change' : 'Enter'} BMC credentials for ${subject}`}
        >
          {saved ? (
            <>
              Saved <Check className="ml-1 h-3 w-3" aria-hidden />
            </>
          ) : (
            'Enter…'
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72" align="start">
        <form
          className="space-y-3"
          onSubmit={handleSubmit((values) => {
            onSave(values);
            onOpenChange(false);
          })}
        >
          {message !== undefined && <p className="text-sm font-medium">{message}</p>}
          <FormInput control={control} name="bmcUsername" label="BMC username" placeholder="root" autoComplete="off" />
          <FormInput
            control={control}
            name="bmcPassword"
            label="BMC password"
            type="password"
            placeholder="••••••"
            autoComplete="off"
          />
          <p className="text-muted-foreground text-xs">{SESSION_ONLY_NOTE}</p>
          <Button type="submit" size="sm" className="w-full">
            Save
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}
