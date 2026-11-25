import {
  ZONE_TELEMETRY_DEVICE_ROLES,
  ZONE_TELEMETRY_DEVICE_STATES,
  type ZoneTelemetryDevice,
  type ZoneTelemetryDeviceRole,
  type ZoneTelemetryDeviceState,
} from '@repo/api-client';
import { Badge, type BadgeProps } from '@repo/ui/components/badge';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { Input } from '@repo/ui/components/input';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@repo/ui/components/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@repo/ui/components/table';
import { Tabs, TabsList, TabsTrigger } from '@repo/ui/components/tabs';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { formatDistanceToNow } from 'date-fns';
import { Activity } from 'lucide-react';
import { Fragment, useState, type ReactNode } from 'react';
import { toast } from 'sonner';

const STATE_DISPLAY: Record<ZoneTelemetryDeviceState, { label: string; variant: BadgeProps['variant'] }> = {
  unreachable: { label: 'Unreachable', variant: 'destructive' },
  credentials_rejected: { label: 'Credentials rejected', variant: 'destructive' },
  degraded: { label: 'Degraded', variant: 'warning' },
  ok: { label: 'OK', variant: 'success' },
  paused: { label: 'Paused', variant: 'info' },
  powered_off: { label: 'Powered off', variant: 'outline' },
  no_data: { label: 'No data', variant: 'outline' },
};

const ROLE_LABELS: Record<ZoneTelemetryDeviceRole, string> = {
  Server: 'Servers',
  PDU: 'PDUs',
  CDU: 'CDUs',
  Switch: 'Switches',
};

const FAILING: ReadonlySet<ZoneTelemetryDeviceState> = new Set(['unreachable', 'credentials_rejected']);

export interface ZoneTelemetryDevicesList {
  devices: ZoneTelemetryDevice[];
  truncated: boolean;
  counts: { role: ZoneTelemetryDeviceRole; state: ZoneTelemetryDeviceState; count: number }[];
}

export interface ZoneTelemetryDevicesCardProps {
  zoneId: string;
  /** Null when the listing failed. */
  listDevices: (query: {
    search?: string;
    role?: ZoneTelemetryDeviceRole;
    state?: ZoneTelemetryDeviceState;
  }) => Promise<ZoneTelemetryDevicesList | null>;
  /** False when the change was refused. */
  setMonitoringPaused: (deviceId: string, monitoringPaused: boolean) => Promise<boolean>;
  /** Each app links the name to its own device page. */
  renderName?: (device: ZoneTelemetryDevice) => ReactNode;
}

export function ZoneTelemetryDevicesCard({
  zoneId,
  listDevices,
  setMonitoringPaused,
  renderName = (device) => device.name,
}: ZoneTelemetryDevicesCardProps) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [role, setRole] = useState<ZoneTelemetryDeviceRole | 'all'>('all');
  const [state, setState] = useState<ZoneTelemetryDeviceState | 'all'>('all');
  const queryKey = ['zone', zoneId, 'telemetry-devices', search, role, state];

  const { data, isPending, isError } = useQuery({
    queryKey,
    queryFn: () =>
      listDevices({
        search: search || undefined,
        role: role === 'all' ? undefined : role,
        state: state === 'all' ? undefined : state,
      }),
  });
  const [updating, setUpdating] = useState(false);

  const result = isError ? null : (data ?? null);
  const countOf = (match: { role?: ZoneTelemetryDeviceRole; state?: ZoneTelemetryDeviceState }) =>
    (result?.counts ?? [])
      .filter(
        (c) =>
          (match.role === undefined || c.role === match.role) && (match.state === undefined || c.state === match.state),
      )
      .reduce((sum, c) => sum + c.count, 0);
  const failingIn = (r?: ZoneTelemetryDeviceRole) =>
    (result?.counts ?? [])
      .filter((c) => (r === undefined || c.role === r) && FAILING.has(c.state))
      .reduce((sum, c) => sum + c.count, 0);
  const roleFilter = role === 'all' ? undefined : role;
  const stateItems = [
    { value: 'all', label: `All states (${countOf({ role: roleFilter })})` },
    ...ZONE_TELEMETRY_DEVICE_STATES.map((s) => ({
      value: s,
      label: `${STATE_DISPLAY[s].label} (${countOf({ role: roleFilter, state: s })})`,
    })),
  ];

  const toggle = async (device: ZoneTelemetryDevice) => {
    const monitoringPaused = !device.monitoringPaused;
    setUpdating(true);
    try {
      if (await setMonitoringPaused(device.id, monitoringPaused)) {
        toast.success(`Monitoring ${monitoringPaused ? 'paused' : 'resumed'} for ${device.name}`);
        await queryClient.invalidateQueries({ queryKey: ['zone', zoneId, 'telemetry-devices'] });
      } else {
        toast.error(`Failed to update ${device.name}.`);
      }
    } catch {
      toast.error(`Failed to update ${device.name}.`);
    } finally {
      setUpdating(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Activity className="h-5 w-5" />
          Device states
        </CardTitle>
        <CardDescription>
          Collection state each device&apos;s zone controller last reported. Unreachable and credentials rejected mean
          the BMC, PDU or switch stopped answering or refused its credentials, and collection backs off until it
          recovers. A PDU with SNMP v3 credentials that only answers v2c also shows credentials rejected, and a switch
          without SNMP credentials shows no data. Pausing stops all collection for a device; it reaches the zone
          controllers within about two minutes.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <Tabs
          value={role}
          onValueChange={(value) => setRole(ZONE_TELEMETRY_DEVICE_ROLES.find((r) => r === value) ?? 'all')}
        >
          <TabsList>
            <TabsTrigger value="all">
              All ({countOf({})})
              {failingIn() > 0 && <span className="text-status-offline ml-1">{failingIn()} failing</span>}
            </TabsTrigger>
            {ZONE_TELEMETRY_DEVICE_ROLES.map((r) => (
              <TabsTrigger key={r} value={r}>
                {ROLE_LABELS[r]} ({countOf({ role: r })})
                {failingIn(r) > 0 && <span className="text-status-offline ml-1">{failingIn(r)} failing</span>}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        <form
          className="flex flex-wrap items-center gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            setSearch(draft.trim());
          }}
        >
          <Input
            className="max-w-xs"
            placeholder="Search name or internal name"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <Button type="submit" variant="outline">
            Search
          </Button>
          <Select
            value={state}
            onValueChange={(value) => setState(ZONE_TELEMETRY_DEVICE_STATES.find((s) => s === value) ?? 'all')}
          >
            <SelectTrigger className="w-[220px]">{stateItems.find((i) => i.value === state)?.label}</SelectTrigger>
            <SelectContent>
              {stateItems.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </form>

        {isPending ? (
          <p className="text-muted-foreground text-sm">Loading devices...</p>
        ) : result === null ? (
          <p className="text-destructive text-sm">Failed to load devices.</p>
        ) : result.devices.length === 0 ? (
          <p className="text-muted-foreground text-sm">No devices match.</p>
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Internal name</TableHead>
                  <TableHead>State</TableHead>
                  <TableHead className="text-right">Collection</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.devices.map((device, i) => (
                  <Fragment key={device.id}>
                    {role === 'all' && device.role !== result.devices[i - 1]?.role && (
                      <TableRow className="hover:bg-transparent">
                        <TableCell colSpan={4} className="text-muted-foreground pt-4 text-xs font-medium uppercase">
                          {ROLE_LABELS[device.role]}
                        </TableCell>
                      </TableRow>
                    )}
                    <TableRow>
                      <TableCell>{renderName(device)}</TableCell>
                      <TableCell>{device.internalName ?? '-'}</TableCell>
                      <TableCell>
                        {device.state === 'no_data' ? (
                          <span className="text-muted-foreground">--</span>
                        ) : (
                          <Badge variant={STATE_DISPLAY[device.state].variant}>
                            {STATE_DISPLAY[device.state].label}
                          </Badge>
                        )}
                        {device.stateSince !== null && device.state !== 'ok' && (
                          <span className="text-muted-foreground ml-2 text-xs">
                            {formatDistanceToNow(new Date(device.stateSince), { addSuffix: true })}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button size="sm" variant="outline" disabled={updating} onClick={() => void toggle(device)}>
                          {device.monitoringPaused ? 'Resume' : 'Pause'}
                        </Button>
                      </TableCell>
                    </TableRow>
                  </Fragment>
                ))}
              </TableBody>
            </Table>
            {result.truncated && (
              <p className="text-muted-foreground text-sm">
                Showing the first {result.devices.length} matches. Narrow the search.
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
