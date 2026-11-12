import { Injectable } from '@nestjs/common';

import type { ChoiceItem, StackChoiceSource } from '../stack-choice';

@Injectable()
export class NetrisVersionsSource implements StackChoiceSource {
  readonly id = 'netris.versions';

  available(): boolean {
    return false;
  }

  async list(): Promise<ChoiceItem[]> {
    return [];
  }
}
