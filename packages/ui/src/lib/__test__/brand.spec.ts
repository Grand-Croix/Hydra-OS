import { afterEach, describe, expect, it } from 'vitest';

import {
  configureUiBrand,
  getHelpdeskUrl,
  getUiBrandAscii,
  getUiBrandLogo,
  getUiBrandLogoMark,
  getUiBrandName,
  resetUiBrandForTests,
} from '../brand';

const TestLogo = () => null;
const TestMark = () => null;

describe('ui brand store', () => {
  afterEach(() => {
    resetUiBrandForTests();
  });

  it('starts with the platform name and no logo, mark or ascii', () => {
    expect(getUiBrandName()).toBe('Platform');
    expect(getHelpdeskUrl()).toBe('');
    expect(getUiBrandLogo()).toBeUndefined();
    expect(getUiBrandLogoMark()).toBeUndefined();
    expect(getUiBrandAscii()).toBeUndefined();
  });

  it('stores the full brand', () => {
    configureUiBrand({
      name: 'Test',
      Logo: TestLogo,
      LogoMark: TestMark,
      ascii: ['TEST'],
      helpdeskUrl: 'https://help',
    });
    expect(getUiBrandName()).toBe('Test');
    expect(getUiBrandLogo()).toBe(TestLogo);
    expect(getUiBrandLogoMark()).toBe(TestMark);
    expect(getUiBrandAscii()).toEqual(['TEST']);
    expect(getHelpdeskUrl()).toBe('https://help');
  });

  it('keeps the fields a later call does not pass', () => {
    configureUiBrand({ name: 'Test', Logo: TestLogo, ascii: ['TEST'] });
    configureUiBrand({ helpdeskUrl: 'https://help' });
    expect(getUiBrandName()).toBe('Test');
    expect(getUiBrandLogo()).toBe(TestLogo);
    expect(getUiBrandAscii()).toEqual(['TEST']);
  });

  it('treats an empty ascii list as unset', () => {
    configureUiBrand({ ascii: [] });
    expect(getUiBrandAscii()).toBeUndefined();
  });

  it('resets to the defaults', () => {
    configureUiBrand({
      name: 'Test',
      Logo: TestLogo,
      LogoMark: TestMark,
      ascii: ['TEST'],
      helpdeskUrl: 'https://help',
    });
    resetUiBrandForTests();
    expect(getUiBrandName()).toBe('Platform');
    expect(getHelpdeskUrl()).toBe('');
    expect(getUiBrandLogo()).toBeUndefined();
    expect(getUiBrandLogoMark()).toBeUndefined();
    expect(getUiBrandAscii()).toBeUndefined();
  });
});
