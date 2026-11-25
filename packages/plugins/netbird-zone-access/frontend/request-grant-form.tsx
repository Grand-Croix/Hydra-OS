import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { Input } from '@repo/ui/components/input';
import { FormNumberInput } from '@repo/ui/form/form-number-input';
import { FormSubmitButton } from '@repo/ui/form/form-submit-button';
import { Copy } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import type { NetbirdZoneSummary } from '../schemas';
import { client } from './api';
import { responseError, thrownError } from './messages';

const requestSchema = z.object({
  ttlHours: z
    .number()
    .int()
    .min(24, 'Grants must last at least 24 hours — NetBird setup keys require a minimum 24-hour expiration.')
    .max(168),
});

type RequestForm = z.infer<typeof requestSchema>;

interface MintedKey {
  zoneName: string;
  setupKey: string;
}

export function RequestGrantForm({ zone, onGranted }: { zone: NetbirdZoneSummary | null; onGranted: () => void }) {
  const form = useForm<RequestForm>({
    resolver: zodResolver(requestSchema),
    defaultValues: { ttlHours: 24 },
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [minted, setMinted] = useState<MintedKey | null>(null);
  const [copied, setCopied] = useState(false);

  const submit = form.handleSubmit(async (values) => {
    if (zone === null) return;
    setSubmitting(true);
    setError(null);
    setMinted(null);
    try {
      const res = await client.netbirdRequestGrant({ body: { zoneId: zone.id, ttlHours: values.ttlHours } });
      if (res.status === 200) {
        setMinted({ zoneName: zone.name, setupKey: res.body.setupKey });
        setCopied(false);
        form.reset({ ttlHours: 24 });
        onGranted();
      } else {
        setError(responseError(res));
      }
    } catch (e) {
      setError(thrownError(e));
    } finally {
      setSubmitting(false);
    }
  });

  const copyKey = async () => {
    if (!minted) return;
    try {
      await navigator.clipboard.writeText(minted.setupKey);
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
          Mint a just-in-time NetBird setup key for the selected zone. The key is shown once — copy it before leaving
          this page.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {/* noValidate: ttlHours' native min/max would otherwise block the submit event before the zod resolver runs. */}
        <form onSubmit={submit} noValidate className="space-y-4">
          <FormNumberInput
            control={form.control}
            name="ttlHours"
            label="Duration (hours)"
            description="How long the grant stays active, from 24 (NetBird's minimum) up to 168 (7 days)."
            min={24}
            max={168}
          />
          {zone === null && (
            <p className="text-muted-foreground text-sm">Select an active zone to request access to it.</p>
          )}
          {error && <p className="text-destructive text-sm">{error}</p>}
          <FormSubmitButton control={form.control} pending={submitting} disabled={zone === null}>
            Request grant
          </FormSubmitButton>
        </form>

        {minted && (
          <div className="mt-4 space-y-2">
            <p className="text-sm font-medium">Setup key for {minted.zoneName}</p>
            <div className="flex items-center gap-2">
              <Input
                readOnly
                value={minted.setupKey}
                aria-label="Setup key"
                onFocus={(e) => e.currentTarget.select()}
              />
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
