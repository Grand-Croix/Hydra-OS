import type { NavView } from '@hydrahost/plugin-sdk';

export const DEFAULT_NAV_VIEW: NavView = 'tenant';

export const NAV_VIEW_LABELS: Record<NavView, string> = {
  tenant: 'Tenant',
  operator: 'Operator',
};

export const NAV_VIEW_STORAGE_SUFFIXES: Record<NavView, string> = {
  tenant: '',
  operator: ':operator',
};

function isNavView(value: string): value is NavView {
  return Object.prototype.hasOwnProperty.call(NAV_VIEW_LABELS, value);
}

export const NAV_VIEWS: ReadonlyArray<NavView> = Object.keys(NAV_VIEW_LABELS).filter(isNavView);
