import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { Input } from '@repo/ui/components/input';
import { FormInput } from '@repo/ui/form/form-input';
import { FormNumberInput } from '@repo/ui/form/form-number-input';
import { FormSubmitButton } from '@repo/ui/form/form-submit-button';
import { Copy } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { client } from './api';

const requestSchema = z.object({
  zoneId: z.string().uuid('Enter a valid zone UUID.'),
  ttlHours: z
    .number()
    .int()
    .min(24, 'Grants must last at least 24 hours — NetBird setup keys require a minimum 24-hour expiration.')
    .max(168),
});

type RequestForm = z.infer<typeof requestSchema>;

export function RequestGrantForm({ onGranted }: { onGranted: () => void }) {
  const form = useForm<RequestForm>({
    resolver: zodResolver(requestSchema),
    defaultValues: { zoneId: '', ttlHours: 24 },
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [setupKey, setSetupKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const submit = form.handleSubmit(async (values) => {
    setSubmitting(true);
    setError(null);
    setSetupKey(null);
    try {
      const res = await client.netbirdRequestGrant({ body: values });
      if (res.status === 200) {
        setSetupKey(res.body.setupKey);
        setCopied(false);
        form.reset({ zoneId: '', ttlHours: 24 });
        onGranted();
      } else {
        setError(
          res.status === 403
            ? 'You are not permitted to request access for this zone.'
            : `Request failed (${res.status}).`,
        );
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  });

  const copyKey = async () => {
    if (!setupKey) return;
    try {
      await navigator.clipboard.writeText(setupKey);
      setError(null);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
      setError('Could not copy to the clipboard — select the key and copy it manually.');
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Request access</CardTitle>
        <CardDescription>
          Mint a just-in-time NetBird setup key for a zone. The key is shown once — copy it before leaving this page.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {/* noValidate: ttlHours' native min/max would otherwise block the submit event before the zod resolver runs. */}
        <form onSubmit={submit} noValidate className="space-y-4">
          <FormInput
            control={form.control}
            name="zoneId"
            label="Zone ID"
            description="UUID of the zone to grant access to."
            placeholder="00000000-0000-0000-0000-000000000000"
          />
          <FormNumberInput
            control={form.control}
            name="ttlHours"
            label="Duration (hours)"
            description="How long the grant stays active, from 24 (NetBird's minimum) up to 168 (7 days)."
            min={24}
            max={168}
          />
          {error && <p className="text-destructive text-sm">{error}</p>}
          <FormSubmitButton pending={submitting}>Request grant</FormSubmitButton>
        </form>

        {setupKey && (
          <div className="mt-4 space-y-2">
            <p className="text-sm font-medium">Setup key</p>
            <div className="flex items-center gap-2">
              <Input readOnly value={setupKey} aria-label="Setup key" onFocus={(e) => e.currentTarget.select()} />
              <Button type="button" variant="outline" size="sm" onClick={copyKey}>
                <Copy className="mr-2 h-4 w-4" />
                {copied ? 'Copied' : 'Copy'}
              </Button>
            </div>
            <p className="text-muted-foreground text-xs">Enroll your peer with this key. It will not be shown again.</p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
