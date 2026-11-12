import { createContext, useContext } from 'react';

import type { SlotContributionEntry, SlotContributionsReader, SlotId } from './slots';

const EMPTY_READER: SlotContributionsReader = { read: () => [] };

/** @experimental */
export const SlotContributionsContext = createContext<SlotContributionsReader>(EMPTY_READER);

/** `useSlotContributions(slot)` returns no entries outside a host provider.
 * @experimental */
export function useSlotContributions<K extends SlotId>(slot: K): readonly SlotContributionEntry<K>[] {
  return useContext(SlotContributionsContext).read(slot);
}
