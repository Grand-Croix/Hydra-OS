import type { UnrackedDeviceCount } from '@repo/api-client';
import { deviceRoleLabel } from '@repo/domain-ui/components/rack-views';
import { HUB_ROLE_LIST_PATHS } from '@repo/domain-ui/hooks/device-role-list-paths';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { Link } from '@tanstack/react-router';

interface DeviceRoleCountRowsProps {
  counts: UnrackedDeviceCount[];
  /** `filters` pill expression each role's list opens with, e.g. `zone:eq:Andromeda|unracked:eq:Yes`. */
  filters: string | undefined;
  emptyMessage: string;
}

/** One `SummaryRow` per role with its count, linking to that role's list pre-filtered. */
export function DeviceRoleCountRows({ counts, filters, emptyMessage }: DeviceRoleCountRowsProps) {
  if (counts.length === 0) return <p className="text-text-muted text-sm">{emptyMessage}</p>;
  return counts.map(({ role, count }) => {
    const listPath = role ? HUB_ROLE_LIST_PATHS[role] : undefined;
    return (
      <SummaryRow key={role ?? 'none'} label={deviceRoleLabel(role)}>
        {listPath && filters ? (
          <Link to={listPath} search={{ filters }} className="text-primary hover:underline">
            {count}
          </Link>
        ) : (
          count
        )}
      </SummaryRow>
    );
  });
}
