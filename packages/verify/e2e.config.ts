import { createTypeSafeAi } from '@ai-sdk/typesafe-ai';
import { decisionExecutor } from '@e2e-dev/decision';
import { web } from '@e2e-dev/web';
import { openrouter } from '@openrouter/ai-sdk-provider';
import type { E2EConfig } from 'e2e';
import {
  OWNER_EMAIL,
  OWNER_PASSWORD,
  RESET_PASSWORD,
  SUPPLY_EMAIL,
  SUPPLY_PASSWORD,
  TEST_PASSWORD,
  WRONG_PASSWORD,
} from './support/auth.js';

// OpenRouter serves Jev on the TypeSafe System One API, so one OpenRouter key covers both models.
const jev = createTypeSafeAi({ apiKey: process.env.OPENROUTER_API_KEY, baseURL: 'https://openrouter.ai/api/v1' });

export default {
  targets: [{ engine: web(), app: { url: process.env.VERIFY_BASE_URL ?? 'http://localhost:5173' } }],
  credentials: {
    owner: { username: OWNER_EMAIL, password: () => OWNER_PASSWORD },
    supplier: { username: SUPPLY_EMAIL, password: () => SUPPLY_PASSWORD },
  },
  secrets: {
    'test-password': TEST_PASSWORD,
    'reset-password': RESET_PASSWORD,
    'wrong-password': WRONG_PASSWORD,
  },
  agents: {
    default: {
      executor: decisionExecutor({
        model: jev.decisionModel('~typesafe/jev-latest'),
        textModel: openrouter('inception/mercury-2.5'),
      }),
    },
  },
} satisfies E2EConfig;
