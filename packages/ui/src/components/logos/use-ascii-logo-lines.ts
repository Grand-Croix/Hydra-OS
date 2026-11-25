import { useMemo } from 'react';
import { getUiBrandAscii } from '../../lib/brand';
import { ASCII_LOGOS } from '../ascii-art/logos';

export function useAsciiLogoLines(logoIndex: number | undefined): string[] {
  const asciiLogos = getUiBrandAscii() ?? ASCII_LOGOS;
  const stableIndex = useMemo(() => {
    if (logoIndex !== undefined) return logoIndex;
    return Math.floor(Math.random() * asciiLogos.length);
  }, [logoIndex, asciiLogos]);
  const asciiLogo = asciiLogos[stableIndex % asciiLogos.length];

  return useMemo(() => asciiLogo.split('\n'), [asciiLogo]);
}
