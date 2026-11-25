import type { ComponentType, SVGProps } from 'react';

type BrandLogo = ComponentType<SVGProps<SVGSVGElement>>;

export type UiBrand = { name: string; Logo?: BrandLogo; LogoMark?: BrandLogo; ascii?: readonly string[] };

const DEFAULT_BRAND_NAME = 'Platform';

let brandName = DEFAULT_BRAND_NAME;
let helpdeskUrl = '';
let brandLogo: BrandLogo | undefined;
let brandLogoMark: BrandLogo | undefined;
let brandAscii: readonly string[] | undefined;

export function configureUiBrand(opts: Partial<UiBrand> & { helpdeskUrl?: string }): void {
  if (opts.name) brandName = opts.name;
  if (opts.helpdeskUrl !== undefined) helpdeskUrl = opts.helpdeskUrl;
  if (opts.Logo !== undefined) brandLogo = opts.Logo;
  if (opts.LogoMark !== undefined) brandLogoMark = opts.LogoMark;
  if (opts.ascii?.length) brandAscii = opts.ascii;
}

export function resetUiBrandForTests(): void {
  brandName = DEFAULT_BRAND_NAME;
  helpdeskUrl = '';
  brandLogo = undefined;
  brandLogoMark = undefined;
  brandAscii = undefined;
}

export const getUiBrandName = (): string => brandName;
export const getHelpdeskUrl = (): string => helpdeskUrl;
export const getUiBrandLogo = (): BrandLogo | undefined => brandLogo;
export const getUiBrandLogoMark = (): BrandLogo | undefined => brandLogoMark;
export const getUiBrandAscii = (): readonly string[] | undefined => brandAscii;
