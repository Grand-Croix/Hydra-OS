import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { Bell } from 'lucide-react';
import { useForm } from 'react-hook-form';

import type { NotificationPreferences } from '@repo/api-client';
import { DEFAULT_NOTIFICATION_PREFERENCES, NotificationPreferencesSchema } from '@repo/api-client';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@repo/ui/components/card';
import { FormCheckbox } from '@repo/ui/form/form-checkbox';
import { FormSubmitButton } from '@repo/ui/form/form-submit-button';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/account/notifications')({
  staticData: { breadcrumb: 'Notifications' },
  component: NotificationSettingsPage,
});

export function NotificationSettingsPage() {
  useDocumentTitle('Notifications');
  const queryClient = useQueryClient();

  const preferencesQuery = tsr.getNotificationPreferences.useQuery({
    queryKey: ['notifications', 'preferences'],
    queryData: {},
  });
  const preferences = preferencesQuery.data?.status === 200 ? preferencesQuery.data.body : undefined;
  // A failed background refetch keeps the last good response, so only show the error when nothing loaded.
  const loadFailed = !preferences && (preferencesQuery.isError || preferencesQuery.data !== undefined);

  const { mutateAsync, isPending } = tsr.updateNotificationPreferences.useMutation({
    meta: { successMessage: 'Notification settings saved' },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['notifications', 'preferences'] });
    },
  });

  const form = useForm<NotificationPreferences>({
    resolver: zodResolver(NotificationPreferencesSchema),
    values: preferences ?? { ...DEFAULT_NOTIFICATION_PREFERENCES },
  });

  const allOff = !form.watch('inApp') && !form.watch('email');

  const onSubmit = async (data: NotificationPreferences) => {
    await mutateAsync({ body: data });
  };

  return (
    <Card>
      <form onSubmit={form.handleSubmit(onSubmit)}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Bell className="h-5 w-5" />
            Notifications
          </CardTitle>
          <CardDescription className="mb-4">
            Choose how you hear about provisioning, interruptions, and alerts.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          {loadFailed ? (
            <p className="text-destructive text-sm">Failed to load notification settings. Please try again.</p>
          ) : null}
          <FormCheckbox
            control={form.control}
            name="inApp"
            label="In-app"
            description="Show notifications in the bell."
            disabled={!preferences}
          />
          <FormCheckbox
            control={form.control}
            name="email"
            label="Email"
            description="Send an email for the same notifications."
            disabled={!preferences}
          />
          {preferences && allOff ? (
            <p className="text-muted-foreground text-sm">You won&apos;t receive any notifications.</p>
          ) : null}
        </CardContent>
        <CardFooter className="justify-end px-4 py-4">
          <FormSubmitButton control={form.control} pending={isPending} disabled={!preferences}>
            Save Changes
          </FormSubmitButton>
        </CardFooter>
      </form>
    </Card>
  );
}
