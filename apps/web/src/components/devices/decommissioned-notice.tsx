import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { Link } from '@tanstack/react-router';
import { Archive } from 'lucide-react';
import type { DeviceRoleConfig, RoleDevice } from './device-roles';

/** Stands in for an edit form once the device is decommissioned. */
export function DecommissionedNotice({
  config,
  deviceId,
}: {
  config: Pick<DeviceRoleConfig<RoleDevice>, 'label' | 'detail'>;
  deviceId: string;
}) {
  const noun = config.label.toLowerCase();
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Archive className="h-5 w-5" />
          {config.label} decommissioned
        </CardTitle>
        <CardDescription>This {noun} has been decommissioned and can no longer be modified.</CardDescription>
      </CardHeader>
      <CardContent>
        <Button variant="outline" asChild>
          <Link {...config.detail(deviceId)}>Back to {noun}</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
