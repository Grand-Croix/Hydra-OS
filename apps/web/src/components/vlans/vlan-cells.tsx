import type { IpamRole } from '@repo/api-client';
import { humanizeEnumValue } from '@repo/domain-ui/enum-options';
import { Badge } from '@repo/ui/components/badge';
import { getIpamStatusBadgeVariant } from '@repo/utils';
import { EmptyCell } from '~/components/empty-cell';

export function IpamStatusBadge({ status }: { status: string }) {
  return <Badge variant={getIpamStatusBadgeVariant(status)}>{humanizeEnumValue(status)}</Badge>;
}

export function IpamRoleBadge({ role }: { role: IpamRole | null }) {
  return role ? <Badge variant="outline">{humanizeEnumValue(role)}</Badge> : <EmptyCell />;
}
