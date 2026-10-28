import type { TagSummary } from '@repo/api-client';
import { Chip } from '@repo/ui/components/link-chip';
import { TagChip } from '@repo/ui/components/tag-chip';
import { Tooltip, TooltipContent, TooltipTrigger } from '@repo/ui/components/tooltip';
import { Tag } from 'lucide-react';

const MAX_VISIBLE = 3;

/** Colored tag chips linking to each tag page; overflow collapses into "+N" with the hidden names on hover. */
export function TagChips({ tags }: { tags: TagSummary[] }) {
  if (tags.length === 0) return <span className="text-muted-foreground">—</span>;
  const shown = tags.slice(0, MAX_VISIBLE);
  const hidden = tags.slice(MAX_VISIBLE);
  return (
    <div className="flex flex-wrap items-center gap-1">
      {shown.map((tag) => (
        <TagChip key={tag.id} to="/tags/$tagId" params={{ tagId: tag.id }} name={tag.name} color={tag.color} />
      ))}
      {hidden.length > 0 && (
        <Tooltip>
          <TooltipTrigger asChild>
            <span>
              <Chip icon={Tag} label={`+${hidden.length}`} />
            </span>
          </TooltipTrigger>
          <TooltipContent>{hidden.map((tag) => tag.name).join(', ')}</TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}
