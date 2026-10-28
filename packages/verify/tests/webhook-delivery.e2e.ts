// Proves: an event a webhook subscribes to is delivered to it, and an event it does not subscribe to is not.
// Setup: a fresh owner's new org with one endpoint per listing event; a supplier listing is edited to raise the event.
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
  webhookUrl,
} from '../support/webhooks.js';

test('a subscribed event is delivered and an unsubscribed event is not', { timeout: 300_000 }, async () => {
  const team = await createTeam('hook-delivery');
  const subscribed = await createWebhook(team.owner.api, {
    endpoint: webhookUrl('subscribed'),
    events: [LISTING_EVENT],
  });
  const other = await createWebhook(team.owner.api, {
    endpoint: webhookUrl('other'),
    events: [OTHER_LISTING_EVENT],
  });

  const listing = await supplierListing();
  const raisedAfter = new Date();
  await touchListing(listing);

  await expect
    .poll(async () => (await storedDeliveries(subscribed.id, { after: raisedAfter })).length, { timeout: 15_000 })
    .toBeGreaterThan(0);
  const deliveredEvents = new Set(
    (await storedDeliveries(subscribed.id, { after: raisedAfter })).map((row) => row.eventType),
  );
  expect([...deliveredEvents]).toEqual([LISTING_EVENT]);
  expect(await storedDeliveries(other.id)).toEqual([]);

  await deleteWebhook(team.owner.api, subscribed.id);
  await deleteWebhook(team.owner.api, other.id);
});
