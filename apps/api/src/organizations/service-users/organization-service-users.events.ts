export const SERVICE_USER_MANAGE_INTENT = { resource: 'service-user', action: 'manage' };

export const SERVICE_USER_EVENTS = {
  created: { resource: 'service-user', action: 'created', actionKey: 'service-user.created' },
  disabled: { resource: 'service-user', action: 'disabled', actionKey: 'service-user.disabled' },
  enabled: { resource: 'service-user', action: 'enabled', actionKey: 'service-user.enabled' },
  removed: { resource: 'service-user', action: 'removed', actionKey: 'service-user.removed' },
  keyMinted: { resource: 'service-user', action: 'key-minted', actionKey: 'service-user.key-minted' },
  keyRevoked: { resource: 'service-user', action: 'key-revoked', actionKey: 'service-user.key-revoked' },
};
