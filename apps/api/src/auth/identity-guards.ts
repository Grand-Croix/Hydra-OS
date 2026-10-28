import { HttpException, HttpStatus } from '@nestjs/common';

export function assertOrganizationNotDeleted(organization: { deletedAt: Date | null }): void {
  if (!organization.deletedAt) return;
  throw new HttpException('This organization has been deleted.', HttpStatus.FORBIDDEN);
}

export function assertUserNotBanned(user: { banned: boolean; banExpires: Date | null }): void {
  if (!user.banned) return;
  if (user.banExpires && user.banExpires <= new Date()) return;
  throw new HttpException('There is an issue with your account, please contact support.', HttpStatus.FORBIDDEN);
}
