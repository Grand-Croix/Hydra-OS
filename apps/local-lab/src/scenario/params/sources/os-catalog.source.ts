import { Inject, Injectable } from '@nestjs/common';

import { TestService } from '../../../test/test.service';
import type { ChoiceItem, StackChoiceQuery, StackChoiceSource } from '../stack-choice';

@Injectable()
export class OsCatalogSource implements StackChoiceSource {
  readonly id = 'os.catalog';

  constructor(@Inject(TestService) private readonly tests: Pick<TestService, 'layerCatalogNative'>) {}

  available(): boolean {
    return true;
  }

  async list(query: StackChoiceQuery): Promise<ChoiceItem[]> {
    const catalog = await this.tests.layerCatalogNative(query.node ?? 0);
    return catalog.baseLayers.map((base) => ({ value: base.slug, label: base.name }));
  }
}
