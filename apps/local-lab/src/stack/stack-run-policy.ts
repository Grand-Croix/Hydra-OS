import { PreconditionFailedException } from '@nestjs/common';

import type { StackOpDef } from './stack-ops';

export interface StackRunOptions {
  allowDataLoss?: boolean;
  force?: boolean;
  confirmDestructive?: boolean;
}

/** The catalog's `destructive` flag is enforced here, not by the launching page: a caller that skips the
 *  confirm gate gets a 412 instead of a silent teardown. */
export function assertRunAllowed(op: StackOpDef, body: Pick<StackRunOptions, 'confirmDestructive'>): void {
  if (op.destructive && body.confirmDestructive !== true) {
    throw new PreconditionFailedException(
      `stack op '${op.id}' is destructive — resend it with confirmDestructive: true once the operator has confirmed it`,
    );
  }
}
