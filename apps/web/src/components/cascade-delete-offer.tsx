import type { DeleteImpact } from '@repo/api-client';
import { Button } from '@repo/ui/components/button';
import { Skeleton } from '@repo/ui/components/skeleton';
import { deleteImpactLabel } from '@repo/utils';
import { type ActionGate, usePermissions } from '~/hooks/use-permissions';

/** ts-rest rejects with the response itself, so a refused delete is a 409 on the thrown value. */
export function isConflict(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'status' in error && error.status === 409;
}

/** Shown only when the user holds delete on the record and on every kind the cascade removes; disabled while permissions load. */
function useCascadeGate(impact: DeleteImpact | undefined): ActionGate {
  const { can, isLoading } = usePermissions();
  if (!impact || impact.refusal) return { visible: false, disabled: true };
  const permitted = [impact.permission, ...impact.removes.map((item) => item.permission)].every((key) => {
    const [resource, action] = key.split(':');
    return can(resource, action);
  });
  return { visible: isLoading || permitted, disabled: isLoading };
}

interface CascadeDeleteOfferProps {
  impact: DeleteImpact | undefined;
  noun: string;
}

export function CascadeDeleteOffer({ impact, noun }: CascadeDeleteOfferProps) {
  const gate = useCascadeGate(impact);
  if (!impact) return <Skeleton className="h-12" />;
  if (impact.refusal) return <p className="text-muted-foreground text-sm">{impact.refusal}</p>;
  return (
    <div className="space-y-2 text-sm" aria-label="Cascade delete">
      <p>Delete the {noun} together with everything it holds instead? This also removes:</p>
      <ul className="list-disc space-y-1 pl-5">
        {impact.removes.map((item) => (
          <li key={item.recordType}>{deleteImpactLabel(item)}</li>
        ))}
      </ul>
      {!gate.visible && (
        <p className="text-muted-foreground">You don&apos;t have permission to delete all of these records.</p>
      )}
    </div>
  );
}

interface CascadeDeleteButtonProps {
  impact: DeleteImpact | undefined;
  isPending: boolean;
  onConfirm: () => void;
}

export function CascadeDeleteButton({ impact, isPending, onConfirm }: CascadeDeleteButtonProps) {
  const gate = useCascadeGate(impact);
  if (!gate.visible) return null;
  return (
    <Button variant="destructive" onClick={onConfirm} disabled={gate.disabled || isPending}>
      {isPending ? 'Deleting...' : 'Delete everything'}
    </Button>
  );
}
