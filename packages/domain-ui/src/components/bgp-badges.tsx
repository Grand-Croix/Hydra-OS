import type { BgpSessionStatus, PrefixListFamily, PrefixListRuleAction } from '@repo/api-client';
import { Badge } from '@repo/ui/components/badge';
import type { ComponentProps } from 'react';

type BadgeVariant = ComponentProps<typeof Badge>['variant'];

const SESSION_STATUS: Record<BgpSessionStatus, { label: string; variant: BadgeVariant }> = {
  ACTIVE: { label: 'Active', variant: 'success' },
  PLANNED: { label: 'Planned', variant: 'info' },
  OFFLINE: { label: 'Offline', variant: 'offline' },
  DECOMMISSIONING: { label: 'Decommissioning', variant: 'warning' },
};

export const BGP_SESSION_STATUS_OPTIONS = Object.entries(SESSION_STATUS).map(([value, { label }]) => ({
  value,
  label,
}));

export function BgpSessionStatusBadge({ status }: { status: BgpSessionStatus }) {
  const { label, variant } = SESSION_STATUS[status];
  return <Badge variant={variant}>{label}</Badge>;
}

const FAMILY_LABEL: Record<PrefixListFamily, string> = { ipv4: 'IPv4', ipv6: 'IPv6' };

export const BGP_FAMILY_OPTIONS = Object.entries(FAMILY_LABEL).map(([value, label]) => ({ value, label }));

export function PrefixListFamilyBadge({ family }: { family: PrefixListFamily }) {
  return <Badge variant="secondary">{FAMILY_LABEL[family]}</Badge>;
}

const RULE_ACTION: Record<PrefixListRuleAction, { label: string; variant: BadgeVariant }> = {
  permit: { label: 'Permit', variant: 'success' },
  deny: { label: 'Deny', variant: 'destructive' },
};

export const PREFIX_LIST_RULE_ACTION_OPTIONS = Object.entries(RULE_ACTION).map(([value, { label }]) => ({
  value,
  label,
}));

export function PrefixListRuleActionBadge({ action }: { action: PrefixListRuleAction }) {
  const { label, variant } = RULE_ACTION[action];
  return <Badge variant={variant}>{label}</Badge>;
}
