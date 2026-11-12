import { Badge } from '@repo/ui/components/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@repo/ui/components/card';
import { createFileRoute } from '@tanstack/react-router';
import { tsr } from '~/lib/api';

import { StackPhaseBadge } from '../-phase-badge';

export const Route = createFileRoute('/_app/stacks/$stackId/graph')({
  component: StackGraphView,
});

// Exit-code contract → color: 0 converged (green) · 75 in progress (amber) ·
// 255 degraded (red) · anything else transient (slate).
function targetColor(exitCode: number | undefined, completedOnce: boolean): string {
  if (exitCode === 0) return 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300';
  if (exitCode === 75) return 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300';
  if (exitCode === 255) return 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300';
  return completedOnce
    ? 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
    : 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300';
}

type Role = {
  name: string;
  phase: string;
  dependsOn: string[];
  controlHostId?: string | null;
  steps: {
    name: string;
    executor: string;
    scope: string;
    targets: {
      target: string;
      status: string;
      exitCode?: number;
      completedOnce: boolean;
      blockedReason?: string | null;
    }[];
  }[];
};

// Layer = 1 + max(layer(dep)), so dependencies sit left of their dependents and edges flow left→right.
const NODE_W = 200;
const NODE_H = 84;
const GAP_X = 72; // horizontal room between layers, for the edges
const GAP_Y = 24;
const PAD = 12;

function computeLayers(roles: Role[]): Map<string, number> {
  const byName = new Map(roles.map((r) => [r.name, r]));
  const layer = new Map<string, number>();
  const visiting = new Set<string>();
  const depth = (name: string): number => {
    const cached = layer.get(name);
    if (cached !== undefined) return cached;
    const role = byName.get(name);
    if (!role || role.dependsOn.length === 0 || visiting.has(name)) {
      layer.set(name, 0);
      return 0;
    }
    visiting.add(name);
    const d = 1 + Math.max(...role.dependsOn.map((dep) => (byName.has(dep) ? depth(dep) : -1)));
    visiting.delete(name);
    layer.set(name, d);
    return d;
  };
  roles.forEach((r) => depth(r.name));
  return layer;
}

// A role node's aggregate step health, for the diagram dots.
function stepDotColor(step: Role['steps'][number]): string {
  const codes = step.targets.map((t) => t.exitCode);
  if (codes.some((c) => c === 255)) return 'bg-red-500';
  if (codes.some((c) => c === 75)) return 'bg-amber-500';
  if (step.targets.length > 0 && step.targets.every((t) => t.exitCode === 0)) return 'bg-green-500';
  if (step.targets.length === 0) return 'bg-slate-300 dark:bg-slate-600';
  return 'bg-blue-500';
}

function StackDag({ roles }: { roles: Role[] }) {
  const layer = computeLayers(roles);
  // Rows within each layer, in the given (topological) order.
  const rowInLayer = new Map<string, number>();
  const perLayerCount = new Map<number, number>();
  for (const r of roles) {
    const l = layer.get(r.name) ?? 0;
    const row = perLayerCount.get(l) ?? 0;
    rowInLayer.set(r.name, row);
    perLayerCount.set(l, row + 1);
  }
  const pos = (name: string) => {
    const l = layer.get(name) ?? 0;
    const row = rowInLayer.get(name) ?? 0;
    return { x: PAD + l * (NODE_W + GAP_X), y: PAD + row * (NODE_H + GAP_Y) };
  };

  const numLayers = Math.max(0, ...[...layer.values()].map((l) => l + 1));
  const maxRows = Math.max(1, ...[...perLayerCount.values()]);
  const width = PAD * 2 + numLayers * NODE_W + Math.max(0, numLayers - 1) * GAP_X;
  const height = PAD * 2 + maxRows * NODE_H + Math.max(0, maxRows - 1) * GAP_Y;

  const edges = roles.flatMap((r) =>
    r.dependsOn
      .filter((dep) => layer.has(dep))
      .map((dep) => {
        const a = pos(dep);
        const b = pos(r.name);
        const x1 = a.x + NODE_W;
        const y1 = a.y + NODE_H / 2;
        const x2 = b.x;
        const y2 = b.y + NODE_H / 2;
        const mx = (x1 + x2) / 2;
        return { key: `${dep}->${r.name}`, d: `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}` };
      }),
  );

  return (
    <div className="overflow-x-auto rounded-md border p-2">
      <div className="relative" style={{ width, height, minWidth: '100%' }}>
        <svg className="pointer-events-none absolute inset-0" width={width} height={height} aria-hidden>
          <defs>
            <marker id="stack-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
              <path d="M0,0 L8,4 L0,8 Z" className="fill-slate-400 dark:fill-slate-500" />
            </marker>
          </defs>
          {edges.map((e) => (
            <path
              key={e.key}
              d={e.d}
              fill="none"
              className="stroke-slate-300 dark:stroke-slate-600"
              strokeWidth={1.5}
              markerEnd="url(#stack-arrow)"
            />
          ))}
        </svg>
        {roles.map((r) => {
          const { x, y } = pos(r.name);
          return (
            <div
              key={r.name}
              className="bg-card absolute flex flex-col justify-between rounded-md border p-2 shadow-sm"
              style={{ left: x, top: y, width: NODE_W, height: NODE_H }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-medium" title={r.name}>
                  {r.name}
                </span>
                <StackPhaseBadge phase={r.phase} />
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {r.steps.map((s) => (
                  <span
                    key={s.name}
                    title={`${s.name} (${s.targets.length} target${s.targets.length === 1 ? '' : 's'})`}
                    className={`h-2 w-2 rounded-full ${stepDotColor(s)}`}
                  />
                ))}
                <span className="text-muted-foreground ml-1 text-[10px]">
                  {r.steps.length} step{r.steps.length === 1 ? '' : 's'}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function StackGraphView() {
  const { stackId } = Route.useParams();
  const { data } = tsr.getStackById.useQuery({
    queryKey: ['stack', stackId],
    queryData: { params: { id: stackId } },
    refetchInterval: 5000,
  });

  const graph = data?.status === 200 ? data.body : undefined;
  if (!graph) return null;

  const order = graph.roleOrder ?? (graph.roles ?? []).map((r) => r.name);
  const roles = order
    .map((name) => (graph.roles ?? []).find((r) => r.name === name))
    .filter((r): r is NonNullable<typeof r> => Boolean(r));

  if (!roles.length) {
    return (
      <p className="text-muted-foreground py-8 text-center">No reconcile graph yet — the first wave hasn’t run.</p>
    );
  }

  return (
    <div className="space-y-4">
      <StackDag roles={roles} />
      {roles.map((role) => (
        <Card key={role.name}>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-2 text-base">
                {role.name}
                <StackPhaseBadge phase={role.phase} />
              </CardTitle>
              <div className="text-muted-foreground flex items-center gap-3 text-xs">
                {role.controlHostId && <span>control: {role.controlHostId}</span>}
                {role.dependsOn.length > 0 && <span>depends on: {role.dependsOn.join(', ')}</span>}
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {role.steps.map((step) => (
              <div key={step.name} className="rounded-md border p-3">
                <div className="flex items-center gap-2 text-sm">
                  <span className="font-medium">{step.name}</span>
                  <Badge variant="outline" className="text-xs">
                    {step.executor}
                  </Badge>
                  <Badge variant="outline" className="text-xs">
                    {step.scope === 'PER_ROLE' ? 'per-role' : 'per-host'}
                  </Badge>
                </div>
                <div className="mt-2 flex flex-wrap gap-1">
                  {step.targets.length ? (
                    step.targets.map((t) => (
                      <span
                        key={t.target}
                        title={t.blockedReason ?? t.status}
                        className={`rounded px-2 py-0.5 text-xs ${targetColor(t.exitCode, t.completedOnce)}`}
                      >
                        {t.target}
                        {typeof t.exitCode === 'number' ? ` · ${t.exitCode}` : ''}
                      </span>
                    ))
                  ) : (
                    <span className="text-muted-foreground text-xs">not dispatched</span>
                  )}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
