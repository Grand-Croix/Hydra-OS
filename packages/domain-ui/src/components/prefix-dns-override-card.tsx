import { zodResolver } from '@hookform/resolvers/zod';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { Skeleton } from '@repo/ui/components/skeleton';
import { FormInput } from '@repo/ui/form/form-input';
import { FormSelect } from '@repo/ui/form/form-select';
import { FormSubmitButton } from '@repo/ui/form/form-submit-button';
import { isIpv4 } from '@repo/utils';
import { Globe } from 'lucide-react';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

const prefixDnsFormSchema = z
  .object({
    serveDns: z.enum(['inherit', 'true', 'false']),
    upstreamOverride: z.string(),
  })
  .superRefine((data, ctx) => {
    if (data.upstreamOverride.trim() === '') return;
    const ips = data.upstreamOverride.split(',').map((s) => s.trim());
    for (const ip of ips) {
      if (ip === '') continue;
      if (!isIpv4(ip)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['upstreamOverride'],
          message: `Invalid IP address: ${ip}`,
        });
        return;
      }
    }
  });

type PrefixDnsFormData = z.infer<typeof prefixDnsFormSchema>;

const serveDnsOptions = [
  { label: 'Inherit from zone', value: 'inherit' },
  { label: 'Enabled', value: 'true' },
  { label: 'Disabled', value: 'false' },
] as const;

export function apiToForm(serveDns: boolean | null, upstreamOverride: string[]): PrefixDnsFormData {
  return {
    serveDns: serveDns === null ? 'inherit' : serveDns ? 'true' : 'false',
    upstreamOverride: upstreamOverride.join(', '),
  };
}

const emptyDefaults: PrefixDnsFormData = {
  serveDns: 'inherit',
  upstreamOverride: '',
};

export function formValuesToPayload(formData: PrefixDnsFormData) {
  return {
    serveDns: formData.serveDns === 'inherit' ? null : formData.serveDns === 'true',
    upstreamOverride: formData.upstreamOverride
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s !== '' && isIpv4(s)),
  };
}

interface PrefixDnsOverrideCardProps {
  override: { serveDns: boolean | null; upstreamOverride: string[] } | null;
  isPending: boolean;
  onSave: (payload: ReturnType<typeof formValuesToPayload>) => Promise<void>;
}

export function PrefixDnsOverrideCard({ override, isPending, onSave }: PrefixDnsOverrideCardProps) {
  const { control, handleSubmit, reset } = useForm<PrefixDnsFormData>({
    resolver: zodResolver(prefixDnsFormSchema),
    defaultValues: emptyDefaults,
  });

  useEffect(() => {
    if (override) {
      reset(apiToForm(override.serveDns, override.upstreamOverride));
    }
  }, [override, reset]);

  if (isPending) return <Skeleton className="h-48" />;

  if (!override) {
    return (
      <Card>
        <CardContent className="py-8 text-center">
          <p className="text-destructive">Failed to load DNS override. Try refreshing the page.</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Globe className="h-5 w-5" />
          DNS Override
        </CardTitle>
        <CardDescription>
          Override zone-level DNS settings for this prefix. &quot;Inherit&quot; uses the zone default.
          &quot;Enabled&quot; serves DNS on this prefix even when DHCP is not served here.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit((formData) => onSave(formValuesToPayload(formData)))} className="space-y-4">
          <FormSelect
            control={control}
            name="serveDns"
            label="Serve DNS"
            options={serveDnsOptions}
            description="Whether the zone controller serves DNS on this prefix (IPv4 prefixes only). Enabled binds the zone controller's local IPs in this prefix even without DHCP; Inherit defers to the zone setting."
          />

          <FormInput
            control={control}
            name="upstreamOverride"
            label="Upstream resolvers override"
            placeholder="e.g. 8.8.8.8, 1.1.1.1"
            description="Comma-separated list of upstream DNS resolvers. Leave empty to use the zone default."
          />

          <div className="pt-2">
            <FormSubmitButton control={control}>Save DNS Override</FormSubmitButton>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
