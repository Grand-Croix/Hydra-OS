import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { Building2, Globe, Mail, Save, SlidersHorizontal } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { EMAIL_MAX_LENGTH, EmailSchema, OrganizationCountrySchema, OrganizationNameSchema } from '@repo/api-client';
import { useSession } from '@repo/auth/client';
import {
  ORGANIZATION_METADATA_HINT,
  type OrganizationProfile,
  organizationProfileBody,
  organizationProfileDefaults,
  organizationProfileFormSchema,
} from '@repo/domain-ui/form/organization-profile-form';
import { Badge } from '@repo/ui/components/badge';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { Separator } from '@repo/ui/components/separator';
import { FormCountrySelect } from '@repo/ui/form/form-country-select';
import { FormInput } from '@repo/ui/form/form-input';
import { FormTextarea } from '@repo/ui/form/form-textarea';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { formatShortDate } from '@repo/utils';
import { BootScreen } from '~/components/boot-screen';
import { SsoSettingsCard } from '~/components/sso-settings-card';
import { ORGANIZATIONS_QUERY } from '~/hooks/organizations-query';
import { activeOrganizationIdOf } from '~/hooks/use-active-organization-id';
import { tsr } from '~/lib/api';
import { PluginSlot } from '~/plugin-host/plugin-slot';

export const Route = createFileRoute('/_app/organizations/settings')({
  staticData: { breadcrumb: 'Settings' },
  component: SettingsPage,
});

const updateOrganizationSchema = (organization: OrganizationProfile | null) =>
  organizationProfileFormSchema(organization).extend({
    name: OrganizationNameSchema,
    email: EmailSchema.or(z.literal('')).optional(),
    country: OrganizationCountrySchema,
  });

type UpdateOrganizationFormData = z.infer<ReturnType<typeof updateOrganizationSchema>>;

function SettingsSkeleton() {
  return <BootScreen />;
}

function SettingsPage() {
  useDocumentTitle('Organization Settings');

  const { data: session } = useSession();
  const queryClient = useQueryClient();
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const activeOrgId = activeOrganizationIdOf(session);

  const { data: organizationsData } = tsr.listOrganizations.useQuery(ORGANIZATIONS_QUERY);

  const activeOrg = organizationsData?.body?.data?.find((o) => o.id === activeOrgId);
  const canEdit = activeOrg?.permissions?.includes('organization:update') ?? false;
  const canConfigureSso = activeOrg?.permissions?.includes('organization:configure-sso') ?? false;
  const canManageIdentityProvider = activeOrg?.permissions?.includes('organization:manage-identity-provider') ?? false;

  const { data: orgData, isLoading } = tsr.getOrganization.useQuery({
    queryKey: ['organization', activeOrgId],
    queryData: {},
    enabled: !!activeOrgId,
  });

  const organization = orgData?.status === 200 ? orgData.body : null;

  const form = useForm<UpdateOrganizationFormData>({
    resolver: zodResolver(updateOrganizationSchema(organization)),
    defaultValues: {
      name: '',
      email: '',
      country: '',
      logo: '',
      metadata: '',
    },
  });

  useEffect(() => {
    if (organization) {
      form.reset({
        name: organization.name,
        email: organization.email ?? '',
        country: organization.country ?? '',
        ...organizationProfileDefaults(organization),
      });
    }
  }, [organization, form]);

  const updateMutation = tsr.updateOrganization.useMutation();

  const onSubmit = async (data: UpdateOrganizationFormData) => {
    if (!activeOrgId || !organization) return;

    setSaveSuccess(false);
    setSaveError(null);

    const res = await updateMutation.mutateAsync({
      body: {
        name: data.name,
        email: data.email || null,
        country: data.country || null,
        ...organizationProfileBody(data, organization),
      },
    });

    if (res.status === 200) {
      setSaveSuccess(true);
      await queryClient.invalidateQueries({ queryKey: ['organization'] });
      await queryClient.invalidateQueries({ queryKey: ['organizations'] });
      setTimeout(() => setSaveSuccess(false), 3000);
    } else {
      setSaveError('Failed to update organization settings');
    }
  };

  if (isLoading || !organization) {
    return <SettingsSkeleton />;
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <SlidersHorizontal className="h-5 w-5" />
              General Settings
            </CardTitle>
            <CardDescription>Update your organization&apos;s basic information.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              <FormInput
                control={form.control}
                name="name"
                label="Organization Name"
                placeholder="My Organization"
                disabled={!canEdit}
              />
              <FormInput
                control={form.control}
                name="email"
                label="Contact Email"
                placeholder="contact@example.com"
                type="email"
                maxLength={EMAIL_MAX_LENGTH}
                description="Primary contact email for your organization."
                disabled={!canEdit}
              />
              <FormCountrySelect
                control={form.control}
                name="country"
                label="Country"
                description="Country where your organization is based."
                disabled={!canEdit}
              />
              <FormInput
                control={form.control}
                name="logo"
                label="Logo URL"
                placeholder="https://example.com/logo.png"
                disabled={!canEdit}
              />
              <FormTextarea
                control={form.control}
                name="metadata"
                label="Metadata"
                placeholder='{"costCenter": "R&D"}'
                description={ORGANIZATION_METADATA_HINT}
                className="font-mono text-xs"
                disabled={!canEdit}
              />

              {canEdit && (
                <div className="flex items-center justify-end gap-3">
                  {saveSuccess && (
                    <span className="text-status-online text-sm font-medium">Settings saved successfully!</span>
                  )}
                  {saveError && <span className="text-destructive text-sm font-medium">{saveError}</span>}
                  <Button type="submit" disabled={updateMutation.isPending || !form.formState.isDirty}>
                    <Save className="mr-2 h-4 w-4" />
                    {updateMutation.isPending ? 'Saving...' : 'Save Changes'}
                  </Button>
                </div>
              )}

              {!canEdit && (
                <p className="text-muted-foreground text-sm">
                  You need the organization:update permission to edit organization settings.
                </p>
              )}
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Building2 className="h-5 w-5" />
              Organization Details
            </CardTitle>
            <CardDescription>Read-only information about your organization.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              <DetailRow icon={<Building2 className="h-4 w-4" />} label="Organization ID" value={organization.id} />
              <Separator />
              <DetailRow
                icon={<Globe className="h-4 w-4" />}
                label="Account Type"
                value={
                  <Badge variant={organization.tenantType === 'SupplyCustomer' ? 'default' : 'secondary'}>
                    {organization.tenantType === 'SupplyCustomer' ? 'Supply Customer' : 'Demand Customer'}
                  </Badge>
                }
              />
              <Separator />
              <DetailRow
                icon={<Mail className="h-4 w-4" />}
                label="Created"
                value={formatShortDate(organization.createdAt)}
              />
              {organization.updatedAt && (
                <>
                  <Separator />
                  <DetailRow
                    icon={<Mail className="h-4 w-4" />}
                    label="Last Updated"
                    value={formatShortDate(organization.updatedAt)}
                  />
                </>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      <SsoSettingsCard
        organizationId={organization.id}
        canConfigure={canConfigureSso}
        canManageIdentityProvider={canManageIdentityProvider}
      />

      {activeOrgId && <PluginSlot name="organization-settings-extras" organizationId={activeOrgId} />}
    </div>
  );
}

function DetailRow({ icon, label, value }: { icon: React.ReactNode; label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between">
      <div className="flex items-center gap-3">
        <span className="text-muted-foreground">{icon}</span>
        <span className="text-sm font-medium">{label}</span>
      </div>
      <div className="text-muted-foreground font-mono text-sm">{value}</div>
    </div>
  );
}
