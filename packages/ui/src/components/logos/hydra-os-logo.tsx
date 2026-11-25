import hydraOsLogoUrl from './hydra-os-logo.png';
import type { LogoProps } from './logo';

// Same 352-unit box as the other brand wordmarks, so callers size every brand alike; the image is centered in it.
export function HydraOsLogo(props: LogoProps) {
  return (
    <svg width="1662" height="352" viewBox="0 0 1662 352" xmlns="http://www.w3.org/2000/svg" {...props}>
      <image href={hydraOsLogoUrl} y="46" width="1662" height="260" />
    </svg>
  );
}
