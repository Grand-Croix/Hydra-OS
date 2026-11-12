import { describe, expect, it } from 'vitest';

import { getAllLeaves, getNavSectionForPathname } from '@repo/ui/lib/nav';
import { buildAppNav } from '../nav';

const supplierNav = buildAppNav({ isSupplier: true, docsUrl: '/docs' });

const Icon = () => null;

function visibleTitles(sections: ReturnType<typeof buildAppNav>, title: string): string[] {
  return sections.find((section) => section.title === title)?.items.map((leaf) => leaf.title) ?? [];
}

describe('buildAppNav', () => {
  it('orders the supplier sections and drops the ones no plugin filled', () => {
    expect(supplierNav.map((section) => section.title)).toEqual([
      'Operations',
      'Physical Infrastructure',
      'Networking',
      'My Rentals',
      'Support & Tools',
    ]);
  });

  it('shows a demand customer only rentals and support', () => {
    const titles = buildAppNav({ isSupplier: false, docsUrl: '/docs' }).map((section) => section.title);
    expect(titles).toEqual(['My Rentals', 'Support & Tools']);
  });

  it('keeps organization pages out of the sidebar', () => {
    expect(getAllLeaves(supplierNav).some((leaf) => leaf.url.startsWith('/organizations'))).toBe(false);
  });

  it('lists the operations pages', () => {
    expect(visibleTitles(supplierNav, 'Operations')).toEqual(['Servers', 'Test Runs']);
  });

  it('lists the physical infrastructure items', () => {
    expect(visibleTitles(supplierNav, 'Physical Infrastructure')).toEqual([
      'Zones',
      'Bridges',
      'Switches',
      'Routers',
      'PDUs',
      'CDUs',
      'Patch Panels',
      'Rack Brushes',
      'Device Models',
      'Racks',
      'Interfaces',
      'Cables',
      'Power Outlets',
      'Ports',
      'Tags',
      'Rack Roles',
    ]);
  });

  it('lists the networking items', () => {
    expect(visibleTitles(supplierNav, 'Networking')).toEqual([
      'VRFs',
      'Prefixes',
      'VLANs',
      'IPs',
      'ASNs',
      'Gateways',
      'BGP',
      'Circuits',
    ]);
  });

  it('opens each grouped item on its first tab', () => {
    const grouped = supplierNav.flatMap((section) => section.items).filter((leaf) => leaf.tabs);
    expect(grouped.map((leaf) => leaf.title)).toEqual([
      'Zones',
      'Device Models',
      'Cables',
      'Ports',
      'Prefixes',
      'VLANs',
      'IPs',
      'BGP',
      'Circuits',
    ]);
    for (const leaf of grouped) expect(leaf.url).toBe(leaf.tabs?.[0]?.url);
  });

  it('keeps every tab page searchable under its item', () => {
    const consoleServerPorts = getAllLeaves(supplierNav).find((leaf) => leaf.url === '/dcim/console-server-ports');
    expect(consoleServerPorts?.sectionTitle).toBe('Physical Infrastructure · Ports');
  });

  it('lists rentals and documentation pages', () => {
    expect(visibleTitles(supplierNav, 'My Rentals')).toEqual(['Deployments', 'Servers Available']);
    expect(visibleTitles(supplierNav, 'Support & Tools')).toEqual(['Documentation']);
  });

  it('resolves detail pages and the cable trace to their section', () => {
    expect(getNavSectionForPathname(supplierNav, '/ipam/ip-addresses/abc')?.title).toBe('Networking');
    expect(getNavSectionForPathname(supplierNav, '/dcim/interfaces/abc')?.title).toBe('Physical Infrastructure');
    expect(getNavSectionForPathname(supplierNav, '/dcim/connections/power')?.title).toBe('Physical Infrastructure');
    expect(getNavSectionForPathname(supplierNav, '/dcim/connections/trace/interface/abc')?.title).toBe(
      'Physical Infrastructure',
    );
  });

  it('drops the nested and alias pages from the nav', () => {
    const allUrls = getAllLeaves(supplierNav).map((leaf) => leaf.url);
    expect(allUrls).not.toContain('/circuits/circuit-terminations');
    expect(allUrls).not.toContain('/bgp/prefix-list-rules');
    expect(allUrls).not.toContain('/dcim/datacenters');
  });
});

describe('buildAppNav with plugin sections', () => {
  it('slots plugin sections into their place in the section order', () => {
    const plugin = (title: string, url: string) => ({ title, icon: Icon, items: [{ title: url, url, icon: Icon }] });
    const merged = buildAppNav({
      isSupplier: true,
      docsUrl: '/docs',
      pluginSections: [plugin('Business', '/plugins/analytics'), plugin('Operations', '/plugins/device-monitoring')],
    });
    expect(merged.map((section) => section.title)).toEqual([
      'Operations',
      'Business',
      'Physical Infrastructure',
      'Networking',
      'My Rentals',
      'Support & Tools',
    ]);
    expect(merged[0]?.items.at(-1)?.url).toBe('/plugins/device-monitoring');
  });
});
