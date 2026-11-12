import { describe, expect, it } from 'vitest';

import { getAllLeaves, getNavSectionForPathname, isLeafActive, type NavLeaf, type NavSection } from '../nav';

const Icon = () => null;

const prefixes: NavLeaf = {
  title: 'Prefixes',
  url: '/ipam/prefixes',
  icon: Icon,
  tabs: [
    { title: 'Prefixes', url: '/ipam/prefixes' },
    { title: 'Roles', url: '/ipam/roles' },
  ],
};

const sections: NavSection[] = [
  { title: 'Networking', icon: Icon, items: [{ title: 'VRFs', url: '/ipam/vrfs', icon: Icon }, prefixes] },
];

describe('isLeafActive', () => {
  it('matches the leaf url and every tab url', () => {
    expect(isLeafActive('/ipam/prefixes/abc', prefixes)).toBe(true);
    expect(isLeafActive('/ipam/roles', prefixes)).toBe(true);
    expect(isLeafActive('/ipam/vrfs', prefixes)).toBe(false);
  });

  it('matches only the root exactly', () => {
    const home = { url: '/' };
    expect(isLeafActive('/', home)).toBe(true);
    expect(isLeafActive('/ipam', home)).toBe(false);
  });
});

describe('getAllLeaves', () => {
  it('lists each tab page after its leaf, labelled with the leaf', () => {
    expect(getAllLeaves(sections).map((leaf) => [leaf.title, leaf.url, leaf.sectionTitle])).toEqual([
      ['VRFs', '/ipam/vrfs', 'Networking'],
      ['Prefixes', '/ipam/prefixes', 'Networking'],
      ['Roles', '/ipam/roles', 'Networking · Prefixes'],
    ]);
  });
});

describe('getNavSectionForPathname', () => {
  it('resolves a tab page to the section of its leaf', () => {
    expect(getNavSectionForPathname(sections, '/ipam/roles/abc')?.title).toBe('Networking');
  });
});
