export const REDISCLOUD_RESOURCE = 'rediscloud';

export const REDISCLOUD_ACTIONS = {
  reconcile: 'reconcile',
  revealCredential: 'reveal-credential',
  status: 'status',
  listZones: 'list-zones',
  provision: 'provision',
  cancel: 'cancel',
} as const;
