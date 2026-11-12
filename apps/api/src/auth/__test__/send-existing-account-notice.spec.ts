import { buildSendExistingAccountNotice } from 'src/auth/auth-client.module';
import type { EmailService } from 'src/email/email.service';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const existingAccountSignUp = vi.fn();
const emailService = { send: { existingAccountSignUp } } as unknown as EmailService;

const send = buildSendExistingAccountNotice(emailService);

beforeEach(() => {
  existingAccountSignUp.mockReset().mockResolvedValue(undefined);
});

describe('buildSendExistingAccountNotice', () => {
  it('emails the stored address and greets the owner by first name', async () => {
    await send({ user: { email: 'ada@example.com', name: 'Ada Lovelace' } });

    expect(existingAccountSignUp).toHaveBeenCalledWith({ email: 'ada@example.com', firstName: 'Ada' });
  });

  it('falls back to a generic greeting when the account has no name', async () => {
    await send({ user: { email: 'ada@example.com', name: '' } });

    expect(existingAccountSignUp).toHaveBeenCalledWith({ email: 'ada@example.com', firstName: 'there' });
  });
});
