import { Button } from '@repo/ui/components/button';
import { Card, CardContent } from '@repo/ui/components/card';

import { STAGE_IDS, STAGE_LABELS, type StageId } from './search';

export function StageStrip({
  counts,
  active,
  onToggle,
}: {
  counts: Record<StageId, number>;
  active: StageId | undefined;
  onToggle: (stage: StageId) => void;
}) {
  return (
    <Card>
      <CardContent className="flex flex-wrap gap-2 py-4">
        {STAGE_IDS.map((stage) => {
          const pressed = active === stage;
          return (
            <Button
              key={stage}
              type="button"
              size="sm"
              variant={pressed ? 'default' : 'outline'}
              aria-pressed={pressed}
              aria-label={`${pressed ? 'Show every device' : `Show only ${STAGE_LABELS[stage].toLowerCase()} devices`}`}
              onClick={() => onToggle(stage)}
              className="gap-2"
            >
              {STAGE_LABELS[stage]}
              <span className="tabular-nums">{counts[stage]}</span>
            </Button>
          );
        })}
      </CardContent>
    </Card>
  );
}
