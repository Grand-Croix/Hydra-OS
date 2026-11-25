import { defineSlot, type ExtensionSlot, type SlotContributionMap } from './slots';

/** The host's own slots, one per bare id. The stable `ExtensionSlot` union holds the same ids, in the same order.
 * @experimental */
export const CORE_SLOTS = [
  defineSlot({ id: 'dashboard-widget', kind: 'block', description: 'Widget cards in the grid on the dashboard.' }),
  defineSlot({ id: 'sidebar-nav', kind: 'nav.item', description: 'Links in the authenticated app sidebar.' }),
  defineSlot({ id: 'public-navbar', kind: 'nav.item', description: 'Links in the public navbar.' }),
  defineSlot({
    id: 'inventory-page-extras',
    kind: 'block',
    description: 'Blocks on the inventory category pages.',
  }),
  defineSlot({
    id: 'inventory-item-cta',
    kind: 'action',
    description: 'A call to action on each inventory item card.',
  }),
  defineSlot({
    id: 'inventory-device-provision',
    kind: 'provider',
    description: 'The primary call to action on the device provision page.',
  }),
  defineSlot({
    id: 'app-banner',
    kind: 'banner',
    description: 'Banners above the page content on every authenticated app route.',
  }),
  defineSlot({
    id: 'deployment-header-actions',
    kind: 'action',
    description: 'Buttons in the deployment header action row.',
  }),
  defineSlot({
    id: 'deployment-overview-cards',
    kind: 'block',
    description: 'Cards at the bottom of the deployment overview page.',
  }),
  defineSlot({
    id: 'organization-settings-extras',
    kind: 'block',
    description: 'Cards at the bottom of the organization settings page.',
  }),
  defineSlot({
    id: 'app-header-actions',
    kind: 'action',
    description: 'Controls in the app header, before the notifications bell.',
  }),
  defineSlot({
    id: 'entity-detail-tabs',
    kind: 'page',
    description: 'Tabs on the server detail page and the zone detail page.',
  }),
  defineSlot({
    id: 'app-search',
    kind: 'source',
    description: 'Search providers whose results the header search shows after the pages.',
  }),
] as const;

// a compile error here means CORE_SLOTS, the ExtensionSlot union and the SlotContributionMap keys hold different ids
const _sameIds: [
  | Exclude<ExtensionSlot | keyof SlotContributionMap, CoreSlotId>
  | Exclude<CoreSlotId, ExtensionSlot & keyof SlotContributionMap>,
] extends [never]
  ? true
  : never = true;
void _sameIds;

/** @experimental */
export type CoreSlotId = (typeof CORE_SLOTS)[number]['id'];

/** Whether a plugin can replace the core slot as a whole, rendering it with the other plugins' contributions as input.
 * Each core slot states its value, so a new one makes the choice. @experimental */
export const CORE_SLOT_REPLACEABLE: { readonly [K in CoreSlotId]: boolean } = {
  'dashboard-widget': true,
  'sidebar-nav': false,
  'public-navbar': false,
  'inventory-page-extras': false,
  'inventory-item-cta': false,
  'inventory-device-provision': false,
  'app-banner': false,
  'deployment-header-actions': false,
  'deployment-overview-cards': false,
  'organization-settings-extras': false,
  'app-header-actions': false,
  'entity-detail-tabs': false,
  'app-search': false,
};
