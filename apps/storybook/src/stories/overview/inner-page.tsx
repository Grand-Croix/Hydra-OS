import { Alert, AlertDescription, AlertTitle } from '@repo/ui/components/alert';
import { Badge } from '@repo/ui/components/badge';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { FactCard } from '@repo/ui/components/fact-card';
import { FactGrid } from '@repo/ui/components/fact-grid';
import { HeaderFact, HeaderFactCopy, HeaderFactLink } from '@repo/ui/components/header-fact';
import { Label } from '@repo/ui/components/label';
import { LinkChip } from '@repo/ui/components/link-chip';
import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import { PageHeader } from '@repo/ui/components/page-header';
import { Skeleton } from '@repo/ui/components/skeleton';
import { StagedTagList } from '@repo/ui/components/staged-tag-list';
import { Switch } from '@repo/ui/components/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@repo/ui/components/table';
import { Tabs, TabsList, TabsTrigger } from '@repo/ui/components/tabs';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { FormInput } from '@repo/ui/form/form-input';
import { FormSelect } from '@repo/ui/form/form-select';
import { FormSubmitButton } from '@repo/ui/form/form-submit-button';
import {
  FileText,
  Fingerprint,
  Hash,
  Info,
  MapPin,
  Network,
  Pencil,
  Plus,
  Settings2,
  Sliders,
  Trash2,
  Warehouse,
} from 'lucide-react';
import { useState, type ComponentType } from 'react';

import { assignedTags, selectOptions, tagOptions } from '../../lib/fixtures';
import { StoryForm } from '../../lib/rhf';

const TABS = ['Overview', 'Related', 'Settings', 'Metadata'] as const;
type Tab = (typeof TABS)[number];

const ROWS = [
  { name: 'Item one', kind: 'Kind A', status: 'success', label: 'Active' },
  { name: 'Item two', kind: 'Kind B', status: 'warning', label: 'Pending' },
  { name: 'Item three', kind: 'Kind A', status: 'offline', label: 'Offline' },
] as const;

const YAML = `network:
  version: 2
  ethernets:
    eth0:
      dhcp4: true
    eth1:
      addresses: [10.0.0.2/24]`;

function InnerHeader({ tab, onTabChange }: { tab: Tab; onTabChange: (tab: Tab) => void }) {
  return (
    <PageHeader
      variant="detail"
      title={<TypewriterText text="Title 1" />}
      description="Optional one-line description of the record."
      meta={
        <>
          <Badge variant="info">Status</Badge>
          <Badge variant="purple">Type</Badge>
        </>
      }
      facts={
        <>
          <HeaderFactLink to="/" label="Linked entity" icon={Warehouse}>
            Entity name
          </HeaderFactLink>
          <HeaderFactLink to="/" label="Location" icon={MapPin}>
            Location
          </HeaderFactLink>
          <HeaderFactLink to="/" label="Related items" icon={Network}>
            12
          </HeaderFactLink>
          <HeaderFact label="Key" icon={Hash}>
            Value
          </HeaderFact>
          <HeaderFactCopy label="Copyable key" icon={Fingerprint} value="copy-me-01" />
        </>
      }
      tags={<StagedTagList assigned={assignedTags} available={tagOptions} onSave={async () => undefined} />}
      actions={
        <>
          <Button size="sm">
            <Plus className="mr-2 h-4 w-4" />
            Primary action
          </Button>
          <Button variant="outline" size="sm">
            <Pencil className="mr-2 h-4 w-4" />
            Edit
          </Button>
        </>
      }
    >
      <Tabs value={tab} onValueChange={(value) => onTabChange(TABS.find((t) => t === value) ?? 'Overview')}>
        <TabsList>
          {TABS.map((name) => (
            <TabsTrigger key={name} value={name}>
              {name}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
    </PageHeader>
  );
}

const editAction = (
  <Button variant="ghost" size="sm" className="h-7 px-2">
    <Pencil className="mr-1 h-3 w-3" />
    Edit
  </Button>
);

function ItemsTableCard({ title, description }: { title: string; description: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Network className="h-5 w-5" />
          {title}
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Kind</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {ROWS.map((row) => (
              <TableRow key={row.name}>
                <TableCell className="font-medium">{row.name}</TableCell>
                <TableCell>{row.kind}</TableCell>
                <TableCell>
                  <Badge variant={row.status}>{row.label}</Badge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

/** Small fact cards side by side (two columns, three on 2xl, one on phones), then full-width blocks. */
function OverviewTab() {
  return (
    <div className="space-y-4">
      <FactGrid>
        <FactCard icon={FileText} title="Card of this" action={editAction}>
          <SummaryRow label="Name">alpha-01</SummaryRow>
          <SummaryRow label="Serial">C4030BO32A50889</SummaryRow>
          <SummaryRow label="Asset tag">{null}</SummaryRow>
        </FactCard>
        <FactCard icon={MapPin} title="Card of that" action={editAction}>
          <SummaryRow label="Zone">
            <LinkChip to="/" icon={Warehouse} label="us-east-1" />
          </SummaryRow>
          <SummaryRow label="Rack">
            <LinkChip to="/" icon={Network} label="R12" secondary="U36 Front" />
          </SummaryRow>
          <SummaryRow label="Face">Front</SummaryRow>
        </FactCard>
        <FactCard icon={Hash} title="Card of counts" action={editAction}>
          <SummaryRow label="Interfaces">52</SummaryRow>
          <SummaryRow label="Cables">48</SummaryRow>
          <SummaryRow label="Prefixes">3</SummaryRow>
        </FactCard>
      </FactGrid>
      <ItemsTableCard
        title="Related items"
        description="Tables take the full width. Title with icon, one-sentence description."
      />
      <Alert>
        <Info className="h-4 w-4" />
        <AlertTitle>Alerts sit directly in the column</AlertTitle>
        <AlertDescription>
          No card around an alert; it carries its own border. Blocked states use the warning variant.
        </AlertDescription>
      </Alert>
    </div>
  );
}

/** Tables and large content: one card each, stacked full width. No second tab strip. */
function RelatedTab() {
  return (
    <div className="space-y-4">
      <ItemsTableCard
        title="First table"
        description="Was a sub-tab before. Never a second tab strip: former sub-tabs become stacked cards."
      />
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FileText className="h-5 w-5" />
            Large content
          </CardTitle>
          <CardDescription>
            Config, logs, or a long document. Full width, below the table, no max-width cap.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <pre className="bg-bg-secondary overflow-x-auto rounded-sm p-4 font-mono text-xs">{YAML}</pre>
        </CardContent>
      </Card>
    </div>
  );
}

/** One card per save unit. Short forms sit side by side; the destructive card is last, full width. */
function SettingsTab() {
  const [enabled, setEnabled] = useState(false);

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Settings2 className="h-5 w-5" />
              Card of settings
            </CardTitle>
            <CardDescription>
              One card per save unit. Short forms share a row; fields stack inside a half-width card.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <StoryForm defaultValues={{ name: '', option: '' }} className="space-y-6">
              {(form) => (
                <>
                  <div className="space-y-4">
                    <FormInput control={form.control} name="name" label="Name" placeholder="Enter a name" />
                    <FormSelect
                      control={form.control}
                      name="option"
                      label="Option"
                      placeholder="Pick one"
                      options={selectOptions}
                      description="Helper text goes under the field, not in a side column. Forms fill the card width."
                    />
                  </div>
                  <div className="flex items-start gap-3">
                    <Switch checked={enabled} onCheckedChange={setEnabled} />
                    <div className="space-y-1">
                      <Label>Toggle setting</Label>
                      <p className="text-text-muted text-sm">
                        Switch, label, one sentence. Save button right-aligned below.
                      </p>
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <FormSubmitButton>Save</FormSubmitButton>
                  </div>
                </>
              )}
            </StoryForm>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Sliders className="h-5 w-5" />
              Another save unit
            </CardTitle>
            <CardDescription>
              Separate card when the fields save through a different action. No back button or page title inside a tab.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <StoryForm defaultValues={{ label: '' }} className="space-y-6">
              {(form) => (
                <>
                  <FormInput control={form.control} name="label" label="Label" placeholder="Enter a label" />
                  <div className="flex justify-end">
                    <FormSubmitButton>Save</FormSubmitButton>
                  </div>
                </>
              )}
            </StoryForm>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Trash2 className="h-5 w-5" />
            Danger zone
          </CardTitle>
          <CardDescription>Destructive card last, full width. Say what is lost in one sentence.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Alert variant="warning">
            <AlertDescription>Warning alert states why the action is blocked, when it is.</AlertDescription>
          </Alert>
          <Button variant="destructive">Destructive action</Button>
        </CardContent>
      </Card>
    </div>
  );
}

/** Always the last tab: the record id, related ids not shown as chips, created and updated. */
function MetadataTab() {
  return (
    <MetadataFacts
      id="0b7c4d2e-1f3a-4c5b-9d8e-7a6f5e4d3c2b"
      related={[{ label: 'Parent', id: '3f2a9c10-6d4b-4e8f-a1c2-9b8d7e6f5a4b' }]}
      createdAt="2026-03-18T14:05:00.000Z"
      updatedAt="2026-09-01T09:30:00.000Z"
    />
  );
}

const TAB_BODY: Record<Tab, ComponentType> = {
  Overview: OverviewTab,
  Related: RelatedTab,
  Settings: SettingsTab,
  Metadata: MetadataTab,
};

/** Sample inner (detail) page; copy this file for a new `$id` route, it is not a library export. Recipe: Guides → Building Pages. */
export function InnerPage() {
  const [tab, setTab] = useState<Tab>('Overview');
  const TabBody = TAB_BODY[tab];

  return (
    <div className="space-y-6 p-4">
      <InnerHeader tab={tab} onTabChange={setTab} />
      <TabBody />
    </div>
  );
}

export function LoadingInnerPage() {
  return (
    <div className="space-y-6 p-4">
      <div className="space-y-3">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-96" />
      </div>
      <Skeleton className="h-64 w-full" />
    </div>
  );
}
