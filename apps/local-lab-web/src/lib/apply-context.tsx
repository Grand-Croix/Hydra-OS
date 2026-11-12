import { createContext, useContext, type ReactNode } from 'react';

import { useApply } from '@/lib/use-apply';

export type ApplyStore = ReturnType<typeof useApply>;

const ApplyContext = createContext<ApplyStore | null>(null);

/** One apply tracker per /config layout, so a run a page starts shows its log and result in the panel. */
export function ApplyProvider({ children }: { children: ReactNode }) {
  return <ApplyContext.Provider value={useApply()}>{children}</ApplyContext.Provider>;
}

export function useApplyStore(): ApplyStore {
  const store = useContext(ApplyContext);
  if (store === null) throw new Error('useApplyStore must be used inside an ApplyProvider');
  return store;
}

/** What a /config page needs to start a registry op through the panel's launcher and tracker. */
export function useApplyRunner(): Pick<ApplyStore, 'runOp' | 'busy' | 'conflict'> {
  const { runOp, busy, conflict } = useApplyStore();
  return { runOp, busy, conflict };
}
