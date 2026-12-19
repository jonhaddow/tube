import { expect, test } from '@playwright/test';
import { open } from './helpers.ts';

// YouTube is faked (fake-youtube.ts): any @handle is a channel with three videos
// a page, made up from its name.

test('a grown-up adds a channel and the kids can watch it', async ({ page, browser }) => {
	await open(page, '/parent');
	await page.getByLabel('Channel').fill('@bluey');
	await page.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(page.getByRole('status')).toHaveText('Added Bluey.');
	await expect(page.getByText('3 videos, fetching older ones…')).toBeVisible();

	// The kids' side needs no sign-in.
	const kids = await browser.newPage({ storageState: { cookies: [], origins: [] } });
	await open(kids, '/');
	await kids.getByRole('link', { name: 'Bluey' }).click();
	await expect(kids.getByRole('heading', { name: 'Bluey' })).toBeVisible();
	await expect(kids.locator('.videos li')).toHaveCount(3);
	await expect(kids.getByText('30 Oct 2026')).toBeVisible();
	await kids.getByRole('link', { name: /bluey episode 9/ }).click();
	await expect(kids.getByRole('heading', { name: 'bluey episode 9' })).toBeVisible();
	await expect(kids.getByText('30 Oct 2026')).toBeVisible();
	await expect(kids.locator('iframe')).toHaveAttribute(
		'src',
		/youtube-nocookie\.com\/embed\/.*enablejsapi=1/
	);
	await kids.getByRole('link', { name: 'Back to Bluey' }).click();
	await expect(kids).toHaveURL(/\/c\//);

	// It's in this device's history on the home page, and plays again from there.
	await kids.getByRole('link', { name: 'All channels' }).click();
	const watched = kids.getByRole('region', { name: /continue watching/i });
	await expect(watched.getByRole('link')).toHaveCount(1);
	await watched.getByRole('link', { name: /bluey episode 9/ }).click();
	await expect(kids.getByRole('heading', { name: 'bluey episode 9' })).toBeVisible();
	await kids.close();

	// And removes it again.
	page.once('dialog', (d) => d.accept());
	await page.getByRole('button', { name: 'Remove' }).click();
	await expect(page.getByText('None yet')).toBeVisible();
});

test('a name searches, and a result can be added', async ({ page }) => {
	await open(page, '/parent');
	await page.getByLabel('Channel').fill('Numberblocks');
	await page.getByRole('button', { name: 'Add', exact: true }).click();
	await page.locator('.results li').first().getByRole('button', { name: 'Add' }).click();
	await expect(page.getByRole('status')).toHaveText('Added Numberblocks.');

	page.once('dialog', (d) => d.accept());
	await page.getByRole('button', { name: 'Remove' }).click();
	await expect(page.getByText('None yet')).toBeVisible();
});

test('the grown-ups’ page needs a sign-in, and only allowed videos play', async ({ browser }) => {
	const kids = await browser.newPage({ storageState: { cookies: [], origins: [] } });
	await open(kids, '/');
	await kids.getByRole('link', { name: 'grown-ups' }).click();
	await expect(kids).toHaveURL(/\/login\?next=%2Fparent/);
	await expect(kids.getByRole('heading', { name: 'Grown-ups only' })).toBeAttached();

	const res = await kids.goto('/v/dQw4w9WgXcQ');
	expect(res?.status()).toBe(404);
	await kids.close();
});

test('kids can search across allowed channels and within a channel', async ({ page, browser }) => {
	await open(page, '/parent');
	for (const [handle, name] of [
		['@bluey', 'Bluey'],
		['@numberblocks', 'Numberblocks']
	]) {
		await page.getByLabel('Channel').fill(handle);
		await page.getByRole('button', { name: 'Add', exact: true }).click();
		await expect(page.getByRole('status')).toHaveText(`Added ${name}.`);
	}

	const kids = await browser.newPage({ storageState: { cookies: [], origins: [] } });
	await open(kids, '/');

	// Global search matches a specific video across channels.
	const homeSearch = kids.getByRole('searchbox', { name: 'Search channels and videos' });
	await homeSearch.fill('bluey 8');
	await homeSearch.press('Enter');
	await expect(kids.locator('.videos li')).toHaveCount(1);
	await expect(kids.getByRole('link', { name: /bluey episode 8/ })).toBeVisible();

	// Clearing restores the full channel list.
	await kids.getByRole('button', { name: 'Clear search' }).click();
	await expect(kids.getByRole('link', { name: 'Numberblocks' })).toBeVisible();

	// In-channel search filters within the channel.
	await kids.getByRole('link', { name: 'Bluey' }).click();
	const chanSearch = kids.getByRole('searchbox', { name: 'Search Bluey' });
	await chanSearch.fill('episode 7');
	await chanSearch.press('Enter');
	await expect(kids.locator('.videos li')).toHaveCount(1);
	await expect(kids.getByRole('link', { name: /bluey episode 7/ })).toBeVisible();
	await kids.close();

	// Clean up channels.
	await open(page, '/parent');
	page.on('dialog', (d) => d.accept());
	for (const remaining of [1, 0]) {
		await page.getByRole('button', { name: 'Remove' }).first().click();
		await expect(page.getByRole('button', { name: 'Remove' })).toHaveCount(remaining);
	}
	await expect(page.getByText('None yet')).toBeVisible();
});

test('kids can browse a channel’s playlists and return to the playlist from a video', async ({
	page,
	browser
}) => {
	await open(page, '/parent');
	await page.getByLabel('Channel').fill('@bluey');
	await page.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(page.getByRole('status')).toHaveText('Added Bluey.');

	const kids = await browser.newPage({ storageState: { cookies: [], origins: [] } });
	await open(kids, '/');
	await kids.getByRole('link', { name: 'Bluey' }).click();
	await kids.getByRole('link', { name: 'Playlists' }).click();
	await expect(kids.getByRole('link', { name: /Best of Bluey/ })).toBeVisible();
	await kids.getByRole('link', { name: /Best of Bluey/ }).click();
	await expect(kids.getByRole('heading', { name: 'Best of Bluey' })).toBeVisible();
	await expect(kids.locator('.videos li')).toHaveCount(2);

	// Playing from a playlist returns to that playlist on Back.
	await kids.getByRole('link', { name: /bluey episode 9/ }).click();
	await expect(kids.getByRole('heading', { name: 'bluey episode 9' })).toBeVisible();
	await kids.getByRole('link', { name: 'Back to Best of Bluey' }).click();
	await expect(kids).toHaveURL(/\/c\/.+\/p\/.+/);
	await kids.close();

	await open(page, '/parent');
	page.once('dialog', (d) => d.accept());
	await page.getByRole('button', { name: 'Remove' }).click();
	await expect(page.getByText('None yet')).toBeVisible();
});

test('a grown-up can ban individual videos and bulk-ban playlists', async ({ page, browser }) => {
	await open(page, '/parent');
	await page.getByLabel('Channel').fill('@bluey');
	await page.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(page.getByRole('status')).toHaveText('Added Bluey.');

	// Management pages require sign-in.
	const kids = await browser.newPage({ storageState: { cookies: [], origins: [] } });
	await kids.goto('/parent/c/UCblueyxxxxxxxxxxxxxxxxx');
	await expect(kids).toHaveURL(/\/login\?next=%2Fparent%2Fc%2F/);

	// Open the channel manager and ban one video.
	await page.getByRole('link', { name: 'Manage' }).click();
	await expect(page.getByRole('heading', { name: 'Bluey' })).toBeVisible();
	const ep7Row = page.locator('.rows li', { hasText: 'bluey episode 7' });
	await ep7Row.getByRole('button', { name: 'Ban' }).click();
	await expect(ep7Row.getByRole('button', { name: 'Unban' })).toBeVisible();

	// Kids can no longer see it or open its URL.
	await open(kids, '/');
	await kids.getByRole('link', { name: 'Bluey' }).click();
	await expect(kids.locator('.videos li')).toHaveCount(2);
	await expect(kids.getByText('bluey episode 7')).toHaveCount(0);
	const res = await kids.goto('/v/bluey-2vvvv');
	expect(res?.status()).toBe(404);

	// Bulk-ban playlists from the Playlists tab.
	await page.getByRole('link', { name: 'Playlists' }).click();
	await expect(page.getByText('Best of Bluey')).toBeVisible();
	await page.getByLabel('Select all (2)').check();
	await page.getByRole('button', { name: 'Ban selected (2)' }).click();
	await expect(page.getByRole('status')).toContainText('Banned 2 playlists.');

	// Both playlists and their videos are hidden from kids (ep7 was already banned too).
	await open(kids, '/');
	await expect(kids.getByText('No channels yet')).toBeVisible();

	// Grown-ups' home shows the banned summary.
	await open(page, '/parent');
	await expect(
		page.getByText('0 videos, fetching older ones… · 3 banned, 2 banned playlists')
	).toBeVisible();

	// Unban Best of Bluey: episodes 9 and 8 come back, ep7 stays banned.
	await page.getByRole('link', { name: 'Manage' }).click();
	await page.getByRole('link', { name: 'Playlists' }).click();
	const bestRow = page.locator('.rows li', { hasText: 'Best of Bluey' });
	await bestRow.getByRole('button', { name: 'Unban' }).click();
	await expect(bestRow.getByRole('button', { name: 'Ban' })).toBeVisible();

	await open(kids, '/');
	await kids.getByRole('link', { name: 'Bluey' }).click();
	await expect(kids.locator('.videos li')).toHaveCount(2);
	await expect(kids.getByText('bluey episode 9')).toBeVisible();
	await kids.close();

	await open(page, '/parent');
	page.once('dialog', (d) => d.accept());
	await page.getByRole('button', { name: 'Remove' }).click();
	await expect(page.getByText('None yet')).toBeVisible();
});
