// Roles whose list takes the shared device pills, per app; the others stay plain counts until their pages exist.
export const HUB_ROLE_LIST_PATHS: Partial<
  Record<
    string,
    | '/dcim/servers'
    | '/dcim/bridges'
    | '/dcim/switches'
    | '/dcim/routers'
    | '/dcim/pdus'
    | '/dcim/cdus'
    | '/dcim/patch-panels'
    | '/dcim/rack-brushes'
  >
> = {
  Server: '/dcim/servers',
  Bridge: '/dcim/bridges',
  Switch: '/dcim/switches',
  Router: '/dcim/routers',
  PDU: '/dcim/pdus',
  CDU: '/dcim/cdus',
  PatchPanel: '/dcim/patch-panels',
  RackBrush: '/dcim/rack-brushes',
};

export const ADMIN_ROLE_LIST_PATHS: Partial<
  Record<string, '/servers' | '/bridges' | '/switches' | '/routers' | '/pdus' | '/cdus'>
> = {
  Server: '/servers',
  Bridge: '/bridges',
  Switch: '/switches',
  Router: '/routers',
  PDU: '/pdus',
  CDU: '/cdus',
};
