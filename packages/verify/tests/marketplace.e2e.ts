// Proves: the server marketplace — public inventory, category pages, a server's detail page, the in-app Servers Available view, its exclusions, and a supplier price change.
// Setup: the seed listing (60-listing.py); serial because every check reads the same seeded fleet and two of them re-price or unlist one listing for their own duration.
import { test } from '@e2e-dev/web';
import { credentials, expect, secrets } from 'e2e';
import { createMember } from '../support/account.js';
import { signIn } from '../support/auth.js';
import {
  anonymousApi,
  cardFor,
  cardPriceText,
  cards,
  cardsFor,
  cardTitles,
  categoryMoney,
  categoryPrices,
  categoryStartPrice,
  chipsetOf,
  deployedServer,
  detailRows,
  escapeRegExp,
  gpuListing,
  hourlyCents,
  listing,
  listings,
  listingStatus,
  money,
  onDemand,
  passLeadWall,
  rentable,
  supplierApi,
  titlesOf,
  weeklyPriceText,
  withListingChange,
} from '../support/marketplace.js';
import { expectAppShell } from '../support/organizations.js';

const SERVER = '00000000-0000-0000-0000-000000000004';
const SERVER_NAME = 'cpu-4';

test.describe('the server marketplace', { serial: true }, () => {
  test(
    'the public inventory and its category page list the seeded servers with specs and price',
    { timeout: 240_000 },
    async ({ app, agent, screen, browser }) => {
      const api = await anonymousApi();
      const listed = await listings(api);
      const seeded = gpuListing(listed);
      const chipset = chipsetOf(seeded);
      const inCategory = cardsFor(onDemand(listed), chipset);
      expect(inCategory.length).toBeGreaterThan(0);

      await app.open('/');
      await expect(browser).toHaveURL(/\/inventory$/, { timeout: 30_000 });
      await expect(screen.getByRole('heading', 'Inventory')).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByRole('link', new RegExp(`^${chipset}`, 'i'))).toContainText(
        `from ${categoryMoney(categoryStartPrice(await categoryPrices(api), chipset))}`,
      );
      await agent.assert(`The public inventory lists the ${chipset} servers with a starting hourly price.`);

      await passLeadWall(browser);
      await app.open(`/inventory/categories/${chipset}`);
      await expect(screen.getByRole('heading', /NVIDIA|CPU/i)).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByRole('dialog')).toHaveCount(0);
      const shown = await cards(browser);
      expect(cardTitles(shown)).toEqual(titlesOf(inCategory));
      const card = cardFor(shown, seeded);
      expect(card.text).toContain(`${seeded.specs.gpu.count}x ${seeded.specs.gpu.model}`);
      expect(card.text).toContain(
        `${seeded.specs.cpu.count}x ${seeded.specs.cpu.model} | ${seeded.specs.cpu.totalCores} cores`,
      );
      expect(card.text).toContain(cardPriceText(seeded));
      expect(card.text).not.toContain(weeklyPriceText(seeded));
      await agent.assert('Each card shows its GPU model and count, its CPUs and cores, and an hourly price.');
    },
  );

  test(
    'the category index lists the server types and each category page shows only its own servers',
    { timeout: 240_000 },
    async ({ app, agent, screen, browser }) => {
      const available = await listings(await anonymousApi());
      const chipset = chipsetOf(gpuListing(available));
      const cpu = cardsFor(onDemand(available), 'cpu');
      expect(cpu.length).toBeGreaterThan(0);

      await app.open('/inventory');
      await expect(screen.getByRole('heading', 'Inventory')).toBeVisible({ timeout: 30_000 });
      for (const category of [chipset.toUpperCase(), 'H100', 'CPU']) {
        await expect(screen.getByRole('link', new RegExp(`^${category}`))).toBeVisible();
      }
      await agent.assert(`The inventory lists GPU and CPU server categories, including ${chipset} and H100.`);

      await passLeadWall(browser);
      await app.open(`/inventory/categories/${chipset}`);
      await expect(screen.getByRole('heading', /NVIDIA/i)).toBeVisible({ timeout: 30_000 });
      expect(cardTitles(await cards(browser))).toEqual(titlesOf(cardsFor(onDemand(available), chipset)));

      await app.open('/inventory/categories/cpu');
      await expect(screen.getByRole('heading', 'CPU')).toBeVisible({ timeout: 30_000 });
      expect(cardTitles(await cards(browser))).toEqual(titlesOf(cpu));
      await agent.assert('The CPU category page lists CPU servers, with no GPU model among the card titles.');
    },
  );

  test(
    "a server's detail page shows its specs, provider zone and price",
    { timeout: 300_000 },
    async ({ app, agent, screen, browser }) => {
      const { user, api } = await createMember('server-detail');
      const seeded = await listing(api, SERVER);
      expect(seeded.location).toBeTruthy();
      await app.clearState();
      await signIn(app, screen, user.email, secrets.get('test-password'));
      await expectAppShell(screen);

      await app.open(`/inventory/${seeded.id}`);
      await expect(screen.getByText('Provider Information')).toBeVisible({ timeout: 30_000 });
      expect(await detailRows(browser)).toMatchObject({
        GPU: seeded.specs.gpu.model,
        'GPU Count': String(seeded.specs.gpu.count),
        CPU: seeded.specs.cpu.model,
        Cores: String(seeded.specs.cpu.totalCores),
        Memory: `${seeded.specs.memory.total} GB`,
      });
      await expect(screen.getByText(seeded.location ?? '', { exact: true })).toBeVisible();
      await expect(screen.getByText(new RegExp(`^${escapeRegExp(cardPriceText(seeded))}per card-hour$`))).toBeVisible();
      await expect(screen.getByText(new RegExp(`^${escapeRegExp(weeklyPriceText(seeded))}per week$`))).toBeVisible();
      await agent.assert(
        "The page shows the server's specs, the zone it is provided from, and an hourly and a weekly price.",
      );
    },
  );

  test(
    'signed in, Servers Available shows the same listings and offers a deploy action',
    { timeout: 300_000 },
    async ({ app, agent, screen, browser }) => {
      const { user } = await createMember('servers-available');
      const available = onDemand(await listings(await anonymousApi()));
      const seeded = gpuListing(available);
      const chipset = chipsetOf(seeded);
      const inCategory = available.filter((candidate) => chipsetOf(candidate) === chipset);
      const deployable = new Set(inCategory.filter(rentable).map((candidate) => candidate.id));
      expect(deployable.size).toBeGreaterThan(0);

      await app.clearState();
      await signIn(app, screen, user.email, secrets.get('test-password'));
      await expectAppShell(screen);
      await agent.act(`Open Servers Available from the sidebar, then choose the ${chipset} category.`);
      await expect(screen.getByRole('link', 'Rent Now').first()).toBeVisible({ timeout: 30_000 });

      const shown = await cards(browser);
      expect(cardTitles(shown)).toEqual(titlesOf(inCategory));
      for (const candidate of inCategory) expect(cardFor(shown, candidate).text).toContain(cardPriceText(candidate));

      await screen.getByRole('link', 'Rent Now').first().tap();
      const opened = /\/inventory\/([0-9a-f-]{36})$/.exec(new URL(await browser.url()).pathname)?.[1] ?? '';
      expect(deployable.has(opened)).toBe(true);
      await expect(screen.getByText('Provider Information')).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByRole('combobox', 'Operating System')).toBeVisible();
      await expect(screen.getByRole('button', 'Provision')).toBeVisible();
      await agent.assert('The deploy form offers an operating system, SSH keys, a project and a Provision button.');
    },
  );

  test(
    'a deployed server and an unlisted server are both absent from the marketplace',
    { timeout: 300_000 },
    async ({ app, agent, screen, browser }) => {
      const api = await anonymousApi();
      const supplier = await supplierApi();
      const deployed = await deployedServer(supplier);
      const all = await listings(api);
      expect(all.map((candidate) => candidate.id)).not.toContain(deployed.id);

      const chipset = chipsetOf(gpuListing(all));
      const { user, api: customer } = await createMember('exclusions');
      expect(await listingStatus(customer, deployed.id)).toBe(404);
      await withListingChange(supplier, SERVER, { isListed: false }, async () => {
        const listed = cardsFor(onDemand(await listings(customer)), chipset);
        expect(listed.map((candidate) => candidate.id)).not.toContain(SERVER);
        expect(await listingStatus(customer, SERVER)).toBe(404);

        await app.clearState();
        await signIn(app, screen, user.email, secrets.get('test-password'));
        await expectAppShell(screen);
        await app.open(`/inventory/category/${chipset}`);
        await expect(
          screen
            .getByRole('link', 'Rent Now')
            .or(screen.getByText(/at capacity/))
            .first(),
        ).toBeVisible({
          timeout: 30_000,
        });
        expect(cardTitles(await cards(browser))).toEqual(titlesOf(listed));
        await agent.assert(
          listed.length === 0
            ? 'The page says it is at capacity and shows no server cards.'
            : 'Each server card on the page shows an On demand status.',
        );

        for (const absent of [SERVER, deployed.id]) {
          await app.open(`/inventory/${absent}`);
          await expect(browser).toHaveURL(/\/inventory\/categories$/, { timeout: 30_000 });
        }
      });

      expect(await listingStatus(customer, SERVER)).toBe(200);
    },
  );

  test(
    'a price change the supplier makes in the app appears in the marketplace',
    { timeout: 300_000 },
    async ({ app, agent, screen, browser }) => {
      const supplier = await supplierApi();
      const { user, api } = await createMember('price-change');
      await withListingChange(supplier, SERVER, { hourlyPrice: 2400, floorHourlyPrice: 1600 }, async () => {
        const chipset = chipsetOf(gpuListing(onDemand(await listings(api))));
        const before = cardPriceText(await listing(api, SERVER));

        await app.clearState();
        const owner = credentials.user('owner');
        await signIn(app, screen, owner.username, owner.password);
        await expectAppShell(screen);
        await app.open('/dcim/servers');
        const row = screen.getByRole('row').filter({ hasText: SERVER_NAME });
        await expect(row).toBeVisible({ timeout: 60_000 });
        await row.getByRole('checkbox').check();
        await screen.getByRole('button', 'Update Monetization').tap();
        await expect(screen.getByRole('dialog')).toBeVisible();
        await screen.getByLabel('Server/Week').first().fill('336.00');
        await screen.getByLabel('Server/Week').last().fill('168.00');
        await screen.getByRole('dialog').getByRole('button', 'Update Monetization').tap();
        await expect(screen.getByRole('dialog')).toHaveCount(0, { timeout: 30_000 });

        const repriced = await listing(api, SERVER);
        expect(repriced.listing.onDemandPrice.perHour.total).toBe(200);
        expect(hourlyCents(repriced)).toBe(25);

        await app.clearState();
        await signIn(app, screen, user.email, secrets.get('test-password'));
        await expectAppShell(screen);
        await app.open(`/inventory/category/${chipset}`);
        await expect(screen.getByText(new RegExp(`^${escapeRegExp(money(25))}per card-hour$`))).toBeVisible({
          timeout: 30_000,
        });
        const card = cardFor(await cards(browser), repriced);
        expect(card.text).toContain(money(25));
        expect(card.text).not.toContain(before);
        await agent.assert(`The ${SERVER_NAME} card shows the price ${money(25)} per card-hour.`);
      });
    },
  );
});
