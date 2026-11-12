import { Module } from '@nestjs/common';
import { CommonModule } from 'src/common/common.module';
import { BoundEmailSender } from './bound-email-sender';
import { EMAIL_SENDER } from './email-sender';
import { EmailService } from './email.service';
import { NodemailerEmailSender } from './nodemailer-email-sender';

@Module({
  imports: [CommonModule],
  providers: [
    NodemailerEmailSender,
    BoundEmailSender,
    { provide: EMAIL_SENDER, useExisting: BoundEmailSender },
    EmailService,
  ],
  exports: [EmailService],
})
export class EmailModule {}
