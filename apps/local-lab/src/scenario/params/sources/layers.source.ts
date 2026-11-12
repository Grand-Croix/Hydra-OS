import { Inject, Injectable } from '@nestjs/common';

import { TestService } from '../../../test/test.service';
import type { ChoiceItem, StackChoiceQuery, StackChoiceSource } from '../stack-choice';

@Injectable()
export class LayersSource implements StackChoiceSource {
  readonly id = 'layers';

  constructor(@Inject(TestService) private readonly tests: Pick<TestService, 'layerCatalogNative'>) {}

  available(): boolean {
    return true;
  }

  async list(query: StackChoiceQuery): Promise<ChoiceItem[]> {
    const catalog = await this.tests.layerCatalogNative(query.node ?? 0);
    return Object.entries(catalog.componentsByBase).flatMap(([base, groups]) =>
      groups.flatMap((group) =>
        group.options.map((o) => ({ value: o.value, label: `${base} · ${group.name} · ${o.label}` })),
      ),
    );
  }
}
