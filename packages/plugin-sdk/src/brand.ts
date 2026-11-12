import type { ComponentType, SVGProps } from 'react';

type BrandLogo = ComponentType<SVGProps<SVGSVGElement>>;

export interface BrandModule {
  Logo: BrandLogo;
  LogoMark: BrandLogo;
  ascii: readonly string[];
}

export function defineBrand(brand: BrandModule): BrandModule {
  return brand;
}
