import type { ZoneSnmpCredentialsRequest } from '@repo/api-client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@repo/ui/components/select';
import { KeyRound } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { SnmpCredentialsForm } from './snmp-credentials-form';

const TARGETS: { value: string; label: string; roles: ZoneSnmpCredentialsRequest['roles'] }[] = [
  { value: 'pdus', label: 'All PDUs', roles: ['PDU'] },
  { value: 'switches', label: 'All switches', roles: ['Switch', 'NetworkSwitch'] },
  { value: 'both', label: 'All PDUs and switches', roles: ['PDU', 'Switch', 'NetworkSwitch'] },
];

/**
 * `usingDefault` counts the devices without their own credentials that now use it; null when the caller cannot tell.
 * `partlySaved` marks a failure after one of several defaults was already stored.
 */
export type ZoneSnmpDefaultResult =
  | { ok: true; usingDefault: number | null }
  | { ok: false; status: number; partlySaved?: boolean };

export function ZoneSnmpCredentialsCard({
  onApply,
}: {
  onApply: (body: ZoneSnmpCredentialsRequest) => Promise<ZoneSnmpDefaultResult>;
}) {
  const [target, setTarget] = useState(TARGETS[0]!);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <KeyRound className="h-5 w-5" />
          SNMP credentials
        </CardTitle>
        <CardDescription>
          Sets the zone default for PDUs or switches. A device with its own SNMP credentials keeps them; one without
          uses the zone default, including devices added later. A switch with neither is pinged but not polled; a PDU
          with neither uses the shared v2c community. Set a single device&apos;s credentials on its SNMP credentials
          tab.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Select
          value={target.value}
          onValueChange={(value) => setTarget(TARGETS.find((t) => t.value === value) ?? target)}
        >
          <SelectTrigger className="w-[240px]">{target.label}</SelectTrigger>
          <SelectContent>
            {TARGETS.map((t) => (
              <SelectItem key={t.value} value={t.value}>
                {t.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <SnmpCredentialsForm
          submitLabel={`Apply to ${target.label.replace(/^All/, 'all')}`}
          onSubmit={async (credentials) => {
            const res = await onApply({ roles: target.roles, credentials });
            if (!res.ok) {
              if (res.partlySaved) {
                return 'At least one default was saved before another failed. Apply again to save all of them.';
              }
              return res.status === 403
                ? 'You do not have permission to set the zone SNMP default.'
                : res.status === 409
                  ? 'This zone has no enrolled zone controller key yet, so its SNMP default cannot be stored.'
                  : 'Failed to save the zone default.';
            }
            toast.success(
              res.usingDefault === null
                ? 'Saved the zone default'
                : res.usingDefault === 0
                  ? 'Saved the zone default; every matching device has its own credentials or none exist yet'
                  : `Saved the zone default; ${res.usingDefault} devices without their own credentials use it`,
            );
            return null;
          }}
        />
      </CardContent>
    </Card>
  );
}
