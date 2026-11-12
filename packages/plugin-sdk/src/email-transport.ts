export interface EmailMessage {
  to: string | string[];
  subject: string;
  html: string;
  from?: string;
}

export interface EmailSender {
  readonly enabled: boolean;
  send(message: EmailMessage): Promise<void>;
}
