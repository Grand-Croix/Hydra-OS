export interface AgentCredential {
  token: string;
  expiresInS: number;
}

export type CredentialSink = (credential: AgentCredential) => Promise<void>;

export interface BearerTokenSource {
  current(): string;
}

export class CredentialHolder implements BearerTokenSource {
  private token: string | null;
  private sink: CredentialSink | null = null;

  constructor(initialToken: string | null = null) {
    this.token = initialToken;
  }

  current(): string {
    if (this.token === null) throw new Error('agent credential not loaded');
    return this.token;
  }

  use(token: string): void {
    this.token = token;
  }

  persistTo(sink: CredentialSink): void {
    this.sink = sink;
  }

  // Swaps in memory before persisting so a failed write never leaves calls on a superseded token.
  async apply(credential: AgentCredential): Promise<void> {
    this.token = credential.token;
    if (this.sink !== null) await this.sink(credential);
  }
}
