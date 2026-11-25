export const ACCEPT_INVITATION_PATH_PREFIX = '/accept-invitation/';

export function acceptInvitationPath(invitationId: string): string {
  return `${ACCEPT_INVITATION_PATH_PREFIX}${encodeURIComponent(invitationId)}`;
}
