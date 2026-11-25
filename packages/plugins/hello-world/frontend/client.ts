import { initClient } from '@ts-rest/core';

import { contractFragment } from '../contract';

export const pluginClient = initClient(contractFragment, { baseUrl: '', baseHeaders: {} });
