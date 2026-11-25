import type { Logger } from '@nestjs/common';

export interface SagaStep {
  name: string;
  execute: () => Promise<unknown>;
  compensate?: () => Promise<unknown>;
}

export class SagaExecutor {
  constructor(private readonly logger: Logger) {}

  async run(steps: SagaStep[]): Promise<void> {
    const completed: SagaStep[] = [];

    for (const step of steps) {
      try {
        await step.execute();
        completed.push(step);
      } catch (error) {
        this.logger.warn(
          `Saga step "${step.name}" failed — running ${completed.length} compensations: ${message(error)}`,
        );
        for (const done of [...completed].reverse()) {
          if (!done.compensate) continue;
          try {
            await done.compensate();
            this.logger.log(`Compensated step "${done.name}"`);
          } catch (compensationError) {
            this.logger.error(`Compensation for "${done.name}" failed: ${message(compensationError)}`);
          }
        }
        throw error;
      }
    }
  }
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
