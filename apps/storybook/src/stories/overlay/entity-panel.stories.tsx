import { Badge } from '@repo/ui/components/badge';
import { Button } from '@repo/ui/components/button';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import {
  EntityPanelCounts,
  EntityPanelFooter,
  EntityPanelHeader,
  EntityPanelSheet,
  EntityPanelSkeleton,
} from '@repo/ui/components/entity-panel';
import { LinkChip } from '@repo/ui/components/link-chip';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { BookmarkCheck, Clock, Info, Rows3, Warehouse } from 'lucide-react';
import { useState } from 'react';

import { withRouter } from '../../lib/decorators';

const meta = {
  title: 'Overlay/EntityPanel',
  component: EntityPanelSheet,
  decorators: [withRouter],
  parameters: {
    docs: {
      description: {
        component:
          'Row side panel for listing pages. `EntityPanelSheet` is the right-hand sheet (Escape closes, arrow up/down call `onStep`); inside it stack `EntityPanelHeader`, optional `EntityPanelCounts`, `DetailSection` blocks and `EntityPanelFooter`. Boss wraps these as `EntityPanel kind=... id=...` with a per-kind registry entry that supplies the query and the sections.',
      },
    },
  },
} satisfies Meta<typeof EntityPanelSheet>;

export default meta;
type Story = StoryObj<typeof Demo>;

// A fake registry entry: what one page ticket supplies for its kind.
const rack = {
  id: '3f2a9c10-6d4b-4e8f-a1c2-9b8d7e6f5a4b',
  name: 'R12',
  status: 'Active',
  zone: 'us-east-1',
  role: 'Compute',
  height: 42,
  createdAt: '2026-03-18 14:05',
  updatedAt: '2026-09-01 09:30',
};

function RackPanelBody({ onClose }: { onClose: () => void }) {
  return (
    <>
      <EntityPanelHeader icon={Rows3} title={rack.name} status={<Badge variant="success">{rack.status}</Badge>} />
      <div className="mt-6 space-y-5">
        <EntityPanelCounts
          counts={[
            { label: 'Devices', value: 38 },
            { label: 'Cables', value: 112 },
          ]}
        />
        <DetailSection icon={Info} title="Details">
          <SummaryRow label="Zone">
            <LinkChip to="/" icon={Warehouse} label={rack.zone} />
          </SummaryRow>
          <SummaryRow label="Role">
            <LinkChip to="/" icon={BookmarkCheck} label={rack.role} />
          </SummaryRow>
          <SummaryRow label="Height">{`${rack.height}U`}</SummaryRow>
          <SummaryRow label="Description">{null}</SummaryRow>
        </DetailSection>
        <DetailSection icon={Clock} title="Timestamps">
          <SummaryRow label="Created">{rack.createdAt}</SummaryRow>
          <SummaryRow label="Updated">{rack.updatedAt}</SummaryRow>
        </DetailSection>
      </div>
      <EntityPanelFooter onClose={onClose} actions={<Button variant="outline">Edit</Button>} fullPage={{ to: '/' }} />
    </>
  );
}

function Demo({ loading = false }: { loading?: boolean }) {
  const [open, setOpen] = useState(true);
  const [step, setStep] = useState(0);
  return (
    <div className="space-y-2 p-6">
      <Button variant="outline" onClick={() => setOpen(true)}>
        Open panel
      </Button>
      <p className="text-text-muted text-sm">Arrow up/down inside the panel stepped {step} row(s).</p>
      <EntityPanelSheet open={open} onOpenChange={setOpen} onStep={(delta) => setStep((s) => s + delta)}>
        {loading ? <EntityPanelSkeleton /> : <RackPanelBody onClose={() => setOpen(false)} />}
      </EntityPanelSheet>
    </div>
  );
}

export const Default: Story = {
  render: () => <Demo />,
};

export const Loading: Story = {
  render: () => <Demo loading />,
};
