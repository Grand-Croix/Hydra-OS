import { Rows3 } from 'lucide-react';
import { FactCard } from '~/components/fact-card';
import { RackElevation } from './rack-elevation';

export function RackElevationCard({ rackId }: { rackId: string }) {
  return (
    <FactCard icon={Rows3} title="Elevation" description="Which device takes each unit, front and rear.">
      <RackElevation rackId={rackId} />
    </FactCard>
  );
}
