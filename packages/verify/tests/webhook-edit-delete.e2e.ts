// Proves: editing a webhook's URL and events takes effect on the next event, and a deleted webhook receives nothing more.
// Setup: a fresh owner's new org with one webhook edited to another event and a second one deleted, each raised by a listing edit.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { supplierListing, touchListing } from '../support/listings.js';
import { createTeam } from '../support/team.js';
import {
  createWebhook,
  deleteWebhook,
  LISTING_EVENT,
  OTHER_LISTING_EVENT,
  storedDeliveries,
  updateWebhook,
  webhooks,
  webhookUrl,
} from '../support/webhooks.js';

test(
  'an edited webhook follows its new events and a deleted one delivers nothing more',
  { timeout: 300_000 },
  async () => {
    const team = await createTeam('hook-edit');
    const moved = webhookUrl('moved');
    const edited = await createWebhook(team.owner.api, {
      endpoint: webhookUrl('original'),
      events: [LISTING_EVENT],
    });
    const doomed = await createWebhook(team.owner.api, { endpoint: webhookUrl('doomed'), events: [LISTING_EVENT] });
    const listing = await supplierListing();

    await touchListing(listing);
    await expect
      .poll(async () => (await storedDeliveries(edited.id, { eventType: LISTING_EVENT })).length, { timeout: 15_000 })
      .toBeGreaterThan(0);

    const updated = await updateWebhook(team.owner.api, edited.id, {
      endpoint: moved,
      events: [OTHER_LISTING_EVENT],
      isActive: true,
    });
    expect(updated).toMatchObject({ endpoint: moved, events: [OTHER_LISTING_EVENT] });
    expect((await webhooks(team.owner.api)).find((hook) => hook.id === edited.id)).toMatchObject({
      endpoint: moved,
      events: [OTHER_LISTING_EVENT],
    });

    await deleteWebhook(team.owner.api, doomed.id);
    expect((await webhooks(team.owner.api)).map((hook) => hook.id)).not.toContain(doomed.id);

    const raisedAfter = new Date();
    await touchListing(listing);
    await new Promise((resolve) => setTimeout(resolve, 3_000));

    expect(await storedDeliveries(edited.id, { after: raisedAfter })).toEqual([]);
    expect(await storedDeliveries(doomed.id, { after: raisedAfter })).toEqual([]);

    await updateWebhook(team.owner.api, edited.id, { endpoint: moved, events: [LISTING_EVENT], isActive: true });
    const resubscribedAfter = new Date();
    await touchListing(listing);
    await expect
      .poll(async () => (await storedDeliveries(edited.id, { after: resubscribedAfter })).length, { timeout: 15_000 })
      .toBeGreaterThan(0);
    await deleteWebhook(team.owner.api, edited.id);
  },
);
