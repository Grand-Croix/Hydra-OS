import { Inject, Injectable } from '@nestjs/common';

import { TestService } from '../../../test/test.service';
import type { ChoiceItem, StackChoiceQuery, StackChoiceSource } from '../stack-choice';

@Injectable()
export class DiskLayoutsSource implements StackChoiceSource {
  readonly id = 'disk-layouts';

  constructor(@Inject(TestService) private readonly tests: Pick<TestService, 'diskLayoutsNative'>) {}

  available(): boolean {
    return true;
  }

  async list(query: StackChoiceQuery): Promise<ChoiceItem[]> {
    const layouts = await this.tests.diskLayoutsNative(query.node ?? 0);
    return layouts.configs.flatMap((c) =>
      c.capabilities.map((config) => ({
        value: `${c.disk_group_name}:${config}`,
        label: `${c.disk_group_name} · ${config}`,
      })),
    );
  }
}
