import { initClient } from '@ts-rest/core';

import { contractFragment } from '../contract';

export const client = initClient(contractFragment, { baseUrl: '', baseHeaders: {} });
