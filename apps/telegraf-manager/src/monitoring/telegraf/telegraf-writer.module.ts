import { Injectable, Module, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { getErrorMessage } from '@repo/utils';

import { logWarning } from '../../logger';

import { TargetRegistry } from './target-registry';
import { TargetsModule } from './targets.module';
import { buildWriterConfig } from './telegraf-config';
import { TelegrafConfigWriterService } from './telegraf-config-writer.service';

@Injectable()
class TelegrafWriterRuntime implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly writer: TelegrafConfigWriterService;

  constructor(registry: TargetRegistry) {
    this.writer = new TelegrafConfigWriterService(() => Promise.resolve(registry.list()), {
      ...buildWriterConfig(),
      isReady: () => registry.isPrimed(),
    });
  }

  onApplicationBootstrap(): void {
    // Fire-and-forget the render loop; never await it or AppModule boot would hang for its lifetime.
    void this.writer.start().catch((error) => logWarning(`telegraf writer loop crashed: ${getErrorMessage(error)}`));
  }

  async onApplicationShutdown(): Promise<void> {
    await this.writer.stop();
  }
}

@Module({
  imports: [TargetsModule],
  providers: [TelegrafWriterRuntime],
})
export class TelegrafWriterModule {}
