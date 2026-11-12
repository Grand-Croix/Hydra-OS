import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { HOST_CONTRACT_REGISTRY, type HostContractRegistry } from '../plugin-host/host-contract-registry';
import type { EmailMessage, EmailSender } from './email-sender';
import { NodemailerEmailSender } from './nodemailer-email-sender';

@Injectable()
export class BoundEmailSender implements EmailSender, OnModuleInit {
  private readonly logger = new Logger(BoundEmailSender.name);

  constructor(
    @Inject(NodemailerEmailSender) private readonly fallback: EmailSender,
    @Inject(HOST_CONTRACT_REGISTRY) private readonly contracts: HostContractRegistry,
    private readonly configService: ConfigService,
  ) {}

  onModuleInit(): void {
    if ((this.configService.get<string>('EMAIL_PROVIDER')?.trim() ?? '') === '') return;
    const provider = this.contracts.provider('hydraos/email-transport/v1') ?? 'core-smtp';
    this.logger.warn(
      `EMAIL_PROVIDER is no longer read. The email transport is the provider of hydraos/email-transport/v1: ${provider}. Remove EMAIL_PROVIDER.`,
    );
  }

  get enabled(): boolean {
    return this.active().enabled;
  }

  send(message: EmailMessage): Promise<void> {
    return this.active().send(message);
  }

  private active(): EmailSender {
    return this.contracts.get('hydraos/email-transport/v1') ?? this.fallback;
  }
}
