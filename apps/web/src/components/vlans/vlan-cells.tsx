import type { IpamRole } from '@repo/api-client';
import { Badge } from '@repo/ui/components/badge';
import { getIpamStatusBadgeVariant } from '@repo/utils';
import { EmptyCell } from '~/components/empty-cell';
import { humanizeEnumValue } from '~/lib/enum-options';

export function IpamStatusBadge({ status }: { status: string }) {
  return <Badge variant={getIpamStatusBadgeVariant(status)}>{humanizeEnumValue(status)}</Badge>;
}

export function IpamRoleBadge({ role }: { role: IpamRole | null }) {
  return role ? <Badge variant="outline">{humanizeEnumValue(role)}</Badge> : <EmptyCell />;
}
