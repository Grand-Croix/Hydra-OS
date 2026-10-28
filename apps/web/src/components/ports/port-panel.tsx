import { TagChips } from '@repo/domain-ui/components/tag-chips';
import { ButtonLink } from '@repo/ui/components/button-link';
import { ConnectionPathBadge } from '@repo/ui/components/connection-card';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import { definePanel } from '@repo/ui/components/entity-panel';
import { Cable, Info, Tag } from 'lucide-react';
import { CableCell, FarEndCell } from '~/components/connection-card';
import { entityIcon } from '~/components/entity-chip';
import { DeviceChip } from '~/components/summary-chips';
import { PORT_KINDS, type BasePortRow, type PortKindConfig } from './port-kinds';

function portPanel<Row extends BasePortRow>(config: PortKindConfig<Row>) {
  return definePanel<Row>(entityIcon(config.entityKind), {
    useItem: config.useItem,
    title: (port) => port.name,
    status: (port) => <ConnectionPathBadge status={port.pathStatus} />,
    sections: (port) => (
      <>
        <DetailSection icon={Info} title="Port">
          <SummaryRow label="Device">
            <DeviceChip summary={port.device} />
          </SummaryRow>
          {config.fields(port)}
          <SummaryRow label="Description">{port.description}</SummaryRow>
        </DetailSection>
        <DetailSection icon={Cable} title="Connection">
          <SummaryRow label="Cable">
            <CableCell connection={port} />
          </SummaryRow>
          <SummaryRow label="Far end">
            <FarEndCell connection={port} />
          </SummaryRow>
        </DetailSection>
        <DetailSection icon={Tag} title="Tags">
          <TagChips tags={port.tags} />
        </DetailSection>
      </>
    ),
    actions: (port) => (
      <ButtonLink variant="outline" {...config.edit(port.id)}>
        Edit
      </ButtonLink>
    ),
    fullPage: (port) => config.detail(port.id),
  });
}

export const consolePortPanel = portPanel(PORT_KINDS.console);
export const consoleServerPortPanel = portPanel(PORT_KINDS.consoleServer);
export const powerPortPanel = portPanel(PORT_KINDS.powerPort);
export const powerOutletPanel = portPanel(PORT_KINDS.powerOutlet);
export const frontPortPanel = portPanel(PORT_KINDS.frontPort);
export const rearPortPanel = portPanel(PORT_KINDS.rearPort);
