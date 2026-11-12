import { useNavigate, type LinkOptions } from '@tanstack/react-router';
import type { LucideIcon } from 'lucide-react';
import * as React from 'react';

import { Button } from './button';
import { CHIP_CLASS, ChipButton, LinkChip } from './link-chip';
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip';
import { cn } from './utils';

type RackFace = 'FRONT' | 'REAR';

const RACK_ELEVATION_TONES = ['compute', 'network', 'power', 'cooling', 'passive', 'other'] as const;
export type RackElevationTone = (typeof RACK_ELEVATION_TONES)[number];

export interface RackElevationDeviceView {
  id: string;
  label: string;
  icon: LucideIcon;
  tone: RackElevationTone;
  face: RackFace;
  /** Detail page; `null` renders the chip without a link. */
  link: LinkOptions | null;
  /** Plain click acts in place (opens a side panel) instead of following `link`; double-click still navigates. */
  onSelect?: () => void;
}

export type RackElevationMountedView = RackElevationDeviceView & { bottomUnit: number; spanU: number };

export interface RackElevationProps {
  startingUnit: number;
  heightU: number;
  devices: RackElevationMountedView[];
  /** Devices racked without a unit, drawn in the strip beside the faces. */
  zeroU: RackElevationDeviceView[];
  highlightDeviceId?: string;
  isPending?: boolean;
}

type FaceFilter = 'both' | RackFace;

const FACE_LABELS: Record<RackFace, string> = { FRONT: 'Front', REAR: 'Rear' };

const VIEW_OPTIONS: { value: FaceFilter; label: string }[] = [
  { value: 'both', label: 'Both' },
  { value: 'FRONT', label: 'Front' },
  { value: 'REAR', label: 'Rear' },
];

const TONES: Record<RackElevationTone, { label: string; className: string }> = {
  compute: { label: 'Compute', className: 'border-status-info/50 bg-status-info/15' },
  network: { label: 'Network', className: 'border-status-purple/50 bg-status-purple/15' },
  power: { label: 'Power', className: 'border-status-warning/50 bg-status-warning/15' },
  cooling: { label: 'Cooling', className: 'border-status-online/50 bg-status-online/15' },
  passive: { label: 'Passive', className: 'border-border bg-muted/60' },
  other: { label: 'Other', className: 'border-border-dim bg-bg-secondary' },
};

const UNIT_HEIGHT = '1.375rem';

// The panel opens as a modal sheet, so a second click would land on its backdrop: wait out a double-click first.
const DOUBLE_CLICK_MS = 250;

function isPlainClick(event: React.MouseEvent) {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

function DeviceChip({
  device,
  highlighted,
  className,
  style,
  hint,
}: {
  device: RackElevationDeviceView;
  highlighted: boolean;
  className?: string;
  style?: React.CSSProperties;
  hint: string;
}) {
  const navigate = useNavigate();
  const selectTimer = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  React.useEffect(() => () => clearTimeout(selectTimer.current), []);
  const { icon: Icon, link, onSelect } = device;
  const chipClass = cn(
    'flex min-w-0 print:break-inside-avoid',
    TONES[device.tone].className,
    highlighted && 'ring-primary ring-offset-background ring-2 ring-offset-1',
    className,
  );

  let chip: React.ReactElement;
  if (link) {
    chip = (
      <LinkChip
        {...link}
        icon={Icon}
        label={device.label}
        className={chipClass}
        style={style}
        aria-current={highlighted ? 'true' : undefined}
        onClick={(event: React.MouseEvent) => {
          if (!onSelect || !isPlainClick(event)) return;
          event.preventDefault();
          clearTimeout(selectTimer.current);
          if (event.detail > 1) void navigate(link);
          else selectTimer.current = setTimeout(onSelect, DOUBLE_CLICK_MS);
        }}
      />
    );
  } else if (onSelect) {
    chip = <ChipButton icon={Icon} label={device.label} className={chipClass} style={style} onClick={onSelect} />;
  } else {
    chip = (
      <span className={cn(CHIP_CLASS, chipClass)} style={style}>
        <Icon className="text-muted-foreground size-3.5 shrink-0" />
        <span className="truncate">{device.label}</span>
      </span>
    );
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>{chip}</TooltipTrigger>
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  );
}

function unitRange(bottomUnit: number, spanU: number) {
  return spanU > 1 ? `U${bottomUnit}–U${bottomUnit + spanU - 1}` : `U${bottomUnit}`;
}

function Face({
  face,
  startingUnit,
  heightU,
  devices,
  highlightDeviceId,
}: {
  face: RackFace;
  startingUnit: number;
  heightU: number;
  devices: RackElevationMountedView[];
  highlightDeviceId?: string;
}) {
  const topUnit = startingUnit + heightU - 1;
  const units = Array.from({ length: heightU }, (_, index) => topUnit - index);
  return (
    <figure className="min-w-0 flex-1 space-y-2 sm:max-w-sm print:break-inside-avoid">
      <figcaption className="text-sm font-medium">{FACE_LABELS[face]}</figcaption>
      <div
        className="border-border-dim grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-1 rounded-md border p-1"
        style={{ gridTemplateRows: `repeat(${heightU}, ${UNIT_HEIGHT})` }}
      >
        {units.map((unit, index) => (
          <React.Fragment key={unit}>
            <span
              className="text-text-muted self-center pr-1 text-right font-mono text-[10px] tabular-nums"
              style={{ gridColumn: 1, gridRow: index + 1 }}
            >
              {unit}
            </span>
            <span
              aria-hidden
              className="border-border-dim/60 border-b border-dashed"
              style={{ gridColumn: 2, gridRow: index + 1 }}
            />
          </React.Fragment>
        ))}
        {devices.map((device) => (
          <DeviceChip
            key={device.id}
            device={device}
            highlighted={device.id === highlightDeviceId}
            className="my-px"
            style={{
              gridColumn: 2,
              gridRow: `${topUnit - (device.bottomUnit + device.spanU - 1) + 1} / span ${device.spanU}`,
            }}
            hint={`${unitRange(device.bottomUnit, device.spanU)} · ${FACE_LABELS[face]}`}
          />
        ))}
      </div>
    </figure>
  );
}

/** Front and rear rack faces drawn bottom-up, one chip per device spanning its units, with a 0U strip beside them. */
export function RackElevation({
  startingUnit,
  heightU,
  devices,
  zeroU,
  highlightDeviceId,
  isPending = false,
}: RackElevationProps) {
  const [view, setView] = React.useState<FaceFilter>('both');
  if (isPending) return <p className="text-muted-foreground text-sm">Loading…</p>;

  const faces: RackFace[] = view === 'both' ? ['FRONT', 'REAR'] : [view];
  const present = new Set([...devices, ...zeroU].map((device) => device.tone));
  const tones = RACK_ELEVATION_TONES.filter((tone) => present.has(tone));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <div role="group" aria-label="Rack face" className="flex gap-1">
          {VIEW_OPTIONS.map((option) => (
            <Button
              key={option.value}
              size="sm"
              variant={view === option.value ? 'secondary' : 'ghost'}
              aria-pressed={view === option.value}
              onClick={() => setView(option.value)}
            >
              {option.label}
            </Button>
          ))}
        </div>
        {tones.length > 0 ? (
          <ul className="text-text-muted flex flex-wrap gap-3 text-xs">
            {tones.map((tone) => (
              <li key={tone} className="flex items-center gap-1.5">
                <span aria-hidden className={cn('size-3 rounded-sm border', TONES[tone].className)} />
                {TONES[tone].label}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <div className="flex flex-wrap items-start gap-4">
        {faces.map((face) => (
          <Face
            key={face}
            face={face}
            startingUnit={startingUnit}
            heightU={heightU}
            devices={devices.filter((device) => device.face === face)}
            highlightDeviceId={highlightDeviceId}
          />
        ))}
        <section aria-label="0U devices" className="w-full space-y-2 sm:w-44 print:break-inside-avoid">
          <p className="text-sm font-medium">0U</p>
          {zeroU.length > 0 ? (
            <ul className="space-y-1">
              {zeroU.map((device) => (
                <li key={device.id}>
                  <DeviceChip
                    device={device}
                    highlighted={device.id === highlightDeviceId}
                    className="h-6"
                    hint={`0U · ${FACE_LABELS[device.face]}`}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-text-muted text-sm">—</p>
          )}
        </section>
      </div>
    </div>
  );
}
