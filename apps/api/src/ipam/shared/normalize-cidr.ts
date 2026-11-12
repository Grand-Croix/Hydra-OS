import { BadRequestException } from '@nestjs/common';
import { normalizeCidrText } from '@repo/device-domain';

export async function normalizeCidr(client: Parameters<typeof normalizeCidrText>[0], input: string): Promise<string> {
  const normalized = await normalizeCidrText(client, input);
  if (!normalized) {
    throw new BadRequestException('Invalid CIDR prefix');
  }
  return normalized;
}
