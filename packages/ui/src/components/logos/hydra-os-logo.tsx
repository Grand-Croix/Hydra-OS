import hydraOsLogoUrl from './hydra-os-logo.png';
import type { LogoProps } from './logo';

// The 352-unit box and 107–297 text band match the other brand wordmarks, so callers size every brand alike.
export function HydraOsLogo(props: LogoProps) {
  return (
    <svg width="1215" height="352" viewBox="0 0 1215 352" xmlns="http://www.w3.org/2000/svg" {...props}>
      <image href={hydraOsLogoUrl} y="107" width="1215" height="190" />
    </svg>
  );
}
