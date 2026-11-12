import { tsr } from '@/lib/api';

import { Code } from './prose';

// the literal is slot 0's port, shown only until the stack config answers
const PORT_OF = {
  lab: { key: 'lab', slotZero: 3002 },
  'lab-web': { key: 'labWeb', slotZero: 5175 },
} as const;

/** A control-center port as this slot binds it. */
export function Port({ of }: { of: keyof typeof PORT_OF }) {
  const cfg = tsr.getStackConfig.useQuery({ queryKey: ['stack-config'] });
  const { key, slotZero } = PORT_OF[of];
  const live = cfg.data?.status === 200 ? cfg.data.body.servicePorts.find((p) => p.key === key)?.value : undefined;
  return <Code>{live === undefined ? `:${slotZero} (slot 0)` : `:${live}`}</Code>;
}
