import type { Browser } from '@e2e-dev/web';
import { z } from 'zod';
import { type AuthApi, createApi, requestFailed } from './auth.js';
import { ownerApi, page, parseResponse } from './organizations.js';

const PriceTierBody = z.object({
  perGpu: z.number().nullish(),
  perCpu: z.number().nullish(),
  total: z.number().nullish(),
});
const PriceBody = z.object({
  perHour: PriceTierBody,
  perWeek: PriceTierBody,
  perMonth: PriceTierBody,
});
const ListingBody = z.object({
  // Sim seed devices carry all-zero UUIDs, which `z.uuid()` rejects.
  id: z.string().min(1),
  name: z.string(),
  location: z.string().nullish(),
  stockStatus: z.string(),
  specs: z.object({
    cpu: z.object({
      model: z.string().nullish(),
      count: z.number().nullish(),
      totalCores: z.number().nullish(),
    }),
    gpu: z.object({ model: z.string().nullish(), count: z.number().nullish() }),
    memory: z.object({ total: z.number().nullish() }),
    storage: z.object({
      ssdCount: z.number().nullish(),
      ssdSize: z.number().nullish(),
      nvmeCount: z.number().nullish(),
      nvmeSize: z.number().nullish(),
    }),
  }),
  networking: z.object({ ipv4: z.string().nullish(), ipv6: z.string().nullish() }),
  listing: z.object({
    isActive: z.boolean(),
    isInterruptibleOnly: z.boolean(),
    onDemandPrice: PriceBody,
  }),
});
const CategoryPriceBody = z.object({ category: z.string(), startPrice: z.number() });
const SupplierServerBody = z.object({
  id: z.string().min(1),
  name: z.string(),
  listing: z.object({ isActive: z.boolean().nullish() }),
  deployment: z.object({ id: z.string() }).nullable().optional(),
});
const SupplierPricesBody = z.object({
  listing: z.object({
    isActive: z.boolean().nullish(),
    isInterruptibleOnly: z.boolean().nullish(),
    onDemandPrice: PriceBody,
    interruptiblePrice: PriceBody,
  }),
});

export type Listing = z.infer<typeof ListingBody>;
export type CategoryPrice = z.infer<typeof CategoryPriceBody>;
export type SupplierServer = z.infer<typeof SupplierServerBody>;
export type Card = { title: string; text: string };
export type ListingState = {
  hourlyPrice: number;
  floorHourlyPrice: number | null;
  isListed: boolean;
  isInterruptibleOnly: boolean;
};

const MONEY = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Listing prices are stored in cents and rendered with `formatPriceFromCentsToDollars`. */
export function money(cents: number): string {
  return MONEY.format(cents / 100);
}

/** A category start price is already in dollars and rendered with `formatPrice`. */
export function categoryMoney(dollars: number): string {
  return MONEY.format(dollars);
}

export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function hourlyCents(listing: Listing): number {
  return listing.listing.onDemandPrice.perHour.perGpu ?? listing.listing.onDemandPrice.perHour.total ?? 0;
}

export function cardPriceText(listing: Listing): string {
  return money(hourlyCents(listing));
}

export function weeklyPriceText(listing: Listing): string {
  return money(listing.listing.onDemandPrice.perWeek.total ?? 0);
}

function titleOf(listing: Listing): string {
  return listing.specs.gpu.model ?? listing.specs.cpu.model ?? listing.name;
}

export async function anonymousApi(): Promise<AuthApi> {
  return createApi();
}

export async function supplierApi(): Promise<AuthApi> {
  return ownerApi();
}

export async function listings(api: AuthApi, filter?: string): Promise<Listing[]> {
  const query = filter ? `&filters=${encodeURIComponent(filter)}` : '';
  const response = await api.request('GET', `/api/v1/inventory?pageSize=100${query}`);
  return parseResponse(response, 200, page(ListingBody), 'listing the marketplace').data;
}

export function onDemand(available: Listing[]): Listing[] {
  return available.filter((listing) => listing.stockStatus === 'on demand');
}

export async function listing(api: AuthApi, deviceId: string): Promise<Listing> {
  return parseResponse(
    await api.request('GET', `/api/v1/inventory/${deviceId}`),
    200,
    ListingBody,
    'reading a listing',
  );
}

export async function listingStatus(api: AuthApi, deviceId: string): Promise<number> {
  return (await api.request('GET', `/api/v1/inventory/${deviceId}`)).status;
}

export async function categoryPrices(api: AuthApi): Promise<CategoryPrice[]> {
  const response = await api.request('GET', '/api/v1/inventory/category-prices');
  return parseResponse(response, 200, page(CategoryPriceBody), 'listing the category prices').data;
}

export function categoryStartPrice(prices: CategoryPrice[], chipset: string): number {
  const category = prices.find((price) => price.category.toLowerCase().includes(chipset.toLowerCase()));
  if (!category) {
    throw new Error(`no category price for ${chipset}; found ${prices.map((price) => price.category).join(', ')}`);
  }
  return category.startPrice;
}

export function gpuListing(available: Listing[]): Listing {
  const found = available.find((candidate) => candidate.specs.gpu.model);
  if (!found) {
    throw new Error(
      `the marketplace lists no GPU server; found ${available.map((one) => one.name).join(', ') || 'none'}`,
    );
  }
  return found;
}

/** The device category a listing's own GPU model belongs to, as the category pages key on. */
export function chipsetOf(listing: Listing): string {
  const model = listing.specs.gpu.model;
  if (!model) return 'cpu';
  return model.split(' ')[1]?.toLowerCase() ?? 'cpu';
}

export function cardsFor(available: Listing[], chipset: string): Listing[] {
  return available.filter((listing) => (listing.specs.gpu.model ? chipsetOf(listing) === chipset : chipset === 'cpu'));
}

/** Mirrors the card's own Rent Now gate, so a CTA is checked against the API rather than a fixed fleet. */
export function rentable(listing: Listing): boolean {
  return (
    listing.stockStatus === 'on demand' &&
    !listing.listing.isInterruptibleOnly &&
    hourlyCents(listing) > 0 &&
    Boolean(listing.networking.ipv4 || listing.networking.ipv6)
  );
}

async function supplierServers(api: AuthApi): Promise<SupplierServer[]> {
  const response = await api.request('GET', '/api/v1/servers?pageSize=100');
  return parseResponse(response, 200, page(SupplierServerBody), "listing the supplier's servers").data;
}

/** The supplier's own view of a server no customer can rent: it has an active deployment. */
export async function deployedServer(api: AuthApi): Promise<SupplierServer> {
  const server = (await supplierServers(api)).find((candidate) => candidate.deployment);
  if (!server)
    throw new Error("the seeded supplier has no deployed server to check the marketplace's exclusion against");
  return server;
}

function listingState(api: AuthApi, deviceId: string): Promise<ListingState> {
  return api.request('GET', `/api/v1/servers/${deviceId}`).then((response) => {
    const server = parseResponse(response, 200, SupplierPricesBody, `reading the listing of ${deviceId}`);
    return {
      hourlyPrice: server.listing.onDemandPrice.perHour.total ?? 0,
      floorHourlyPrice: server.listing.interruptiblePrice.perHour.total ?? null,
      isListed: server.listing.isActive ?? false,
      isInterruptibleOnly: server.listing.isInterruptibleOnly ?? false,
    };
  });
}

async function setListing(api: AuthApi, deviceId: string, state: ListingState): Promise<void> {
  const response = await api.request('PATCH', `/api/v1/servers/${deviceId}/listing`, {
    hourlyPrice: state.hourlyPrice,
    ...(state.floorHourlyPrice === null ? {} : { floorHourlyPrice: state.floorHourlyPrice }),
    billingFrequency: 'Weekly',
    isListed: state.isListed,
    isInterruptibleOnly: state.isInterruptibleOnly,
  });
  if (response.status !== 200) throw requestFailed(`updating the listing of ${deviceId}`, response);
}

/** Applies a listing change for the duration of `run`, restoring the supplier's own values even when the test fails. */
export async function withListingChange<T>(
  api: AuthApi,
  deviceId: string,
  change: Partial<ListingState>,
  run: () => Promise<T>,
): Promise<T> {
  const before = await listingState(api, deviceId);
  await setListing(api, deviceId, { ...before, ...change });
  let failure: unknown = null;
  let result: T | undefined;
  try {
    result = await run();
  } catch (error) {
    failure = error;
  }
  await setListing(api, deviceId, before);
  if (failure !== null) throw failure;
  return result as T;
}

/** The public category pages gate their listings behind the marketing lead wall; this passes it without filing a lead. */
export async function passLeadWall(browser: Browser): Promise<void> {
  await browser.evaluate(() => {
    localStorage.setItem('leadEmail', 'verify-marketplace@brokkr.local');
    return null;
  });
}

/** The listing detail page renders its specs as a label/value list; this reads those pairs. */
export function detailRows(browser: Browser): Promise<Record<string, string>> {
  return browser.evaluate(() => {
    const rows: Record<string, string> = {};
    for (const row of Array.from(document.querySelectorAll('dl > div'))) {
      const label = row.querySelector('dt')?.textContent?.trim();
      const value = row.querySelector('dd')?.textContent?.trim();
      if (label && value) rows[label] = value;
    }
    return rows;
  });
}

/** Every listing card on the grid, titled by the heading the card renders. */
export function cards(browser: Browser): Promise<Card[]> {
  return browser.evaluate(() =>
    Array.from(document.querySelectorAll('[class*="auto-rows-fr"] > div')).map((card) => ({
      title: (card.querySelector('p')?.textContent ?? '').trim(),
      text: (card.textContent ?? '').replace(/\s+/g, ' ').trim(),
    })),
  );
}

export function cardTitles(shown: Card[]): string[] {
  return shown.map((card) => card.title).sort();
}

export function titlesOf(listed: Listing[]): string[] {
  return listed.map(titleOf).sort();
}

export function cardFor(shown: Card[], listing: Listing): Card {
  const match = shown.find((card) => card.title === titleOf(listing));
  if (!match) {
    throw new Error(`no card titled "${titleOf(listing)}" in ${cardTitles(shown).join(', ') || 'an empty grid'}`);
  }
  return match;
}
