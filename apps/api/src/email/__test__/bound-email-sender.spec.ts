import {
  type ContractDefinition,
  CORE_CONTRACTS,
  type EmailMessage,
  type EmailSender,
  provideContract,
} from '@hydrahost/plugin-sdk';
import type { ContractBindingTable } from '@hydrahost/plugins-config';
import { Logger, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { pluginContractWiring } from '../../plugin-host/contract-collector';
import { ContractRegistryModule } from '../../plugin-host/contract-registry.module';
import {
  contractDefinitionMap,
  HOST_CONTRACT_REGISTRY,
  HostContractRegistry,
} from '../../plugin-host/host-contract-registry';
import { BoundEmailSender } from '../bound-email-sender';
import { NodemailerEmailSender } from '../nodemailer-email-sender';

const EMAIL_TRANSPORT = 'hydraos/email-transport/v1';
const MAILER_ID = 'stand-in-mailer';
const EMAIL_DEFINITIONS = contractDefinitionMap(Object.values<ContractDefinition>(CORE_CONTRACTS));
const message: EmailMessage = { to: 'a@example.com', subject: 'Hi', html: '<p>x</p>' };

class StandInMailer implements EmailSender {
  readonly enabled = true;
  readonly sent: EmailMessage[] = [];

  async send(sent: EmailMessage): Promise<void> {
    this.sent.push(sent);
  }
}

@Module({
  providers: [
    StandInMailer,
    provideContract(EMAIL_TRANSPORT, StandInMailer),
    pluginContractWiring(MAILER_ID, { provides: [EMAIL_TRANSPORT] }, emailTable(MAILER_ID), EMAIL_DEFINITIONS).collector,
  ],
})
class StandInMailerModule {}

function emailTable(provider: string | null): ContractBindingTable {
  return {
    rows: [
      provider === null
        ? {
            contract: EMAIL_TRANSPORT,
            cardinality: 'one',
            runsOn: 'hub',
            provider: null,
            candidates: [],
            reason: 'owner-fallback',
            fallback: 'core-smtp',
            definedBy: 'hydraos',
            slots: [],
          }
        : {
            contract: EMAIL_TRANSPORT,
            cardinality: 'one',
            runsOn: 'hub',
            provider,
            candidates: [provider],
            reason: 'only-candidate',
            definedBy: 'hydraos',
            slots: [],
          },
    ],
    problems: [],
    configFile: undefined,
  };
}

async function compose(provider: string | null, attached: boolean): Promise<TestingModule> {
  return Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({ ignoreEnvFile: true }),
      ContractRegistryModule,
      ...(attached ? [StandInMailerModule] : []),
    ],
    providers: [NodemailerEmailSender, BoundEmailSender],
  })
    .overrideProvider(HOST_CONTRACT_REGISTRY)
    .useValue(new HostContractRegistry(emailTable(provider), EMAIL_DEFINITIONS))
    .compile();
}

describe('BoundEmailSender', () => {
  beforeEach(() => {
    vi.stubEnv('SMTP_HOST', '');
    vi.stubEnv('EMAIL_PROVIDER', '');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('sends through core smtp when no plugin holds the email transport', async () => {
    const moduleRef = await compose(null, false);
    const smtp = moduleRef.get(NodemailerEmailSender);
    const smtpSend = vi.spyOn(smtp, 'send').mockResolvedValue(undefined);
    const sender = moduleRef.get(BoundEmailSender);

    expect(sender.enabled).toBe(smtp.enabled);
    await sender.send(message);
    expect(smtpSend).toHaveBeenCalledWith(message);
  });

  it('sends through the bound provider', async () => {
    const moduleRef = await compose(MAILER_ID, true);
    const sender = moduleRef.get(BoundEmailSender);

    await sender.send(message);

    expect(sender.enabled).toBe(true);
    expect(moduleRef.get(StandInMailer).sent).toEqual([message]);
  });

  it('throws instead of falling back when the bound provider did not attach', async () => {
    const sender = (await compose(MAILER_ID, false)).get(BoundEmailSender);

    expect(() => sender.send(message)).toThrow(`"${EMAIL_TRANSPORT}"`);
  });

  it('warns that EMAIL_PROVIDER is no longer read and names the core fallback', async () => {
    vi.stubEnv('EMAIL_PROVIDER', 'mailgun');
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    (await compose(null, false)).get(BoundEmailSender).onModuleInit();

    expect(warn).toHaveBeenCalledExactlyOnceWith(
      'EMAIL_PROVIDER is no longer read. The email transport is the provider of hydraos/email-transport/v1: core-smtp. Remove EMAIL_PROVIDER.',
    );
  });

  it('warns that EMAIL_PROVIDER is no longer read and names the bound plugin', async () => {
    vi.stubEnv('EMAIL_PROVIDER', 'mailgun');
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    (await compose(MAILER_ID, true)).get(BoundEmailSender).onModuleInit();

    expect(warn).toHaveBeenCalledExactlyOnceWith(
      'EMAIL_PROVIDER is no longer read. The email transport is the provider of hydraos/email-transport/v1: stand-in-mailer. Remove EMAIL_PROVIDER.',
    );
  });

  it('stays silent when EMAIL_PROVIDER is unset', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    (await compose(null, false)).get(BoundEmailSender).onModuleInit();

    expect(warn).not.toHaveBeenCalled();
  });
});
