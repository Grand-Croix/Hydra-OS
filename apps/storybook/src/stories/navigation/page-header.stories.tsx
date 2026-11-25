import { Badge } from '@repo/ui/components/badge';
import { Button } from '@repo/ui/components/button';
import { ClickToCopyString } from '@repo/ui/components/click-to-copy-string';
import { HeaderFact, HeaderFactLink } from '@repo/ui/components/header-fact';
import { PageHeader } from '@repo/ui/components/page-header';
import { StagedTagList } from '@repo/ui/components/staged-tag-list';
import { Tabs, TabsList, TabsTrigger } from '@repo/ui/components/tabs';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Cpu, Hash, Pencil, Plus, Rows3, Warehouse } from 'lucide-react';

import { withRouter } from '../../lib/decorators';
import { assignedTags, tagOptions } from '../../lib/fixtures';

const meta = {
  title: 'Navigation/PageHeader',
  component: PageHeader,
  parameters: {
    layout: 'padded',
    docs: {
      description: {
        component:
          'Flat page header that sits directly on the page, never inside a Card. `description` is the one-line explanation under a listing title; `meta` is the badge/id/fact row under a detail title; `tags` is the tag editor on its own line under `meta`; `actions` render on the right; `children` is the tab strip. Detail pages use `variant="detail"`: a grey band that bleeds to the content edges, `description` then the `meta` badges beside the title (wrapping under it when the row is full), then `facts` as at most six joined `HeaderFact` boxes on one line (an empty fact renders no box) and `tags`; the tab strip sits under the band. See Overview → Listing Page and Inner Page for full-page usage.',
      },
    },
  },
  args: { title: 'Title 1' },
} satisfies Meta<typeof PageHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: { description: 'Sub: one sentence that explains what the default view lists.' },
};

export const WithMetaAndActions: Story = {
  args: {
    meta: (
      <>
        <ClickToCopyString value="0b7c4d2e-1f3a-4c5b-9d8e-7a6f5e4d3c2b" />
        <Badge variant="info">Status</Badge>
        <span>Key: value</span>
      </>
    ),
    actions: (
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
    ),
  },
};

export const WithTags: Story = {
  args: {
    meta: (
      <>
        <ClickToCopyString value="0b7c4d2e-1f3a-4c5b-9d8e-7a6f5e4d3c2b" />
        <Badge variant="info">Status</Badge>
      </>
    ),
    tags: <StagedTagList assigned={assignedTags} available={tagOptions} onSave={async () => undefined} />,
  },
};

export const WithTabs: Story = {
  args: {
    description: 'Tabs go in as children so they sit under the title row.',
    children: (
      <Tabs defaultValue="all">
        <TabsList>
          <TabsTrigger value="all">All items</TabsTrigger>
          <TabsTrigger value="archived">Archived</TabsTrigger>
        </TabsList>
      </Tabs>
    ),
  },
};

export const Detail: Story = {
  decorators: [withRouter],
  args: {
    variant: 'detail',
    description: 'Optional one-line description of the record.',
    meta: (
      <>
        <Badge variant="offline">Offline</Badge>
        <Badge variant="info">Planned</Badge>
      </>
    ),
    facts: (
      <>
        <HeaderFactLink to="/" label="Model" icon={Cpu}>
          Dell PowerEdge R760 · 2U
        </HeaderFactLink>
        <HeaderFactLink to="/" label="Zone" icon={Warehouse}>
          Andro
        </HeaderFactLink>
        <HeaderFactLink to="/" label="Rack" icon={Rows3}>
          R12 · U9 Front
        </HeaderFactLink>
        <HeaderFact label="Serial" icon={Hash}>
          SN-4471-0928
        </HeaderFact>
      </>
    ),
    tags: <StagedTagList assigned={assignedTags} available={tagOptions} onSave={async () => undefined} />,
    actions: (
      <Button variant="outline" size="sm">
        <Pencil className="mr-2 h-4 w-4" />
        Edit
      </Button>
    ),
    children: (
      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="metadata">Metadata</TabsTrigger>
        </TabsList>
      </Tabs>
    ),
  },
};
