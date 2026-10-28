import { IS_PUBLIC_KEY } from '@hydrahost/plugin-sdk';
import { SetMetadata } from '@nestjs/common';

export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
