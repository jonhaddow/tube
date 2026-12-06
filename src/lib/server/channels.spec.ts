import { describe, expect, it } from 'vitest';
import {
	addChannel,
	channelVideos,
	getVideo,
	listChannels,
	removeChannel,
	searchAll,
	sync,
	syncIfDue
} from './channels.ts';
import { fakeYoutube } from './fake-youtube.ts';
import { testDb } from './test-db.ts';
import type { ChannelInfo } from './youtube.ts';

const info = (id: string, title = id): ChannelInfo => ({
	id: `UC${id.padEnd(22, 'x')}`,
	title,
	handle: null,
	avatar: null
});

describe('channels', () => {
	it('adds a channel with its newest videos, then fetches older ones in syncs', async () => {
		const db = await testDb();
		const c = info('bluey', 'Bluey');
		await addChannel(db, fakeYoutube, c, new Date('2026-11-10T08:00:00Z'));
		expect(await listChannels(db)).toMatchObject([
			{ title: 'Bluey', videos: 3, fetchingOlder: true }
		]);

		// Checked just now, so the sync only goes back through older pages (two more).
		const done = await sync(db, fakeYoutube, new Date('2026-11-10T08:10:00Z'));
		expect(done).toEqual(['Bluey: older', 'Bluey: older']);
		expect(await listChannels(db)).toMatchObject([{ videos: 9, fetchingOlder: false }]);

		const { videos, more } = await channelVideos(db, c.id, 5);
		expect(videos).toHaveLength(5);
		expect(more).toBe(true);
		// Newest first.
		expect(videos[0].title).toMatch(/episode 9$/);
	});

	it('refreshes channels not checked for six hours', async () => {
		const db = await testDb();
		await addChannel(db, fakeYoutube, info('a'), new Date('2026-11-10T00:00:00Z'));
		await sync(db, fakeYoutube, new Date('2026-11-10T00:10:00Z'));
		expect(await sync(db, fakeYoutube, new Date('2026-11-10T05:00:00Z'))).toEqual([]);
		expect(await sync(db, fakeYoutube, new Date('2026-11-10T07:00:00Z'))).toEqual(['a: newest']);
	});

	it('syncs on visits at most every 10 minutes', async () => {
		const db = await testDb();
		await addChannel(db, fakeYoutube, info('a'), new Date('2026-11-10T00:00:00Z'));
		expect(await syncIfDue(db, fakeYoutube, new Date('2026-11-10T00:01:00Z'))).toEqual([
			'a: older',
			'a: older'
		]);
		expect(await syncIfDue(db, fakeYoutube, new Date('2026-11-10T00:05:00Z'))).toBeNull();
		expect(await syncIfDue(db, fakeYoutube, new Date('2026-11-10T00:12:00Z'))).toEqual([]);
	});

	it('only plays videos of allowed channels, and removing one removes its videos', async () => {
		const db = await testDb();
		const c = info('numberblocks');
		await addChannel(db, fakeYoutube, c);
		const [first] = (await channelVideos(db, c.id, 1)).videos;
		expect(await getVideo(db, first.id)).toMatchObject({ channelId: c.id });
		expect(await getVideo(db, 'notallowed1')).toBeNull();

		await removeChannel(db, c.id);
		expect(await getVideo(db, first.id)).toBeNull();
		expect(await listChannels(db)).toEqual([]);
	});

	it('searches allowed channels and videos locally, including multi-word and escaped wildcards', async () => {
		const db = await testDb();
		const bluey = info('bluey', 'Bluey');
		const blocks = info('numberblocks', 'Numberblocks');
		await addChannel(db, fakeYoutube, bluey);
		await addChannel(db, fakeYoutube, blocks);

		// Multi-word matching across channel title and video title.
		const multi = await searchAll(db, 'BLUEY 9', 10);
		expect(multi.channels).toEqual([]);
		expect(multi.videos).toHaveLength(1);
		expect(multi.videos[0]).toMatchObject({ title: 'bluey episode 9', channelTitle: 'Bluey' });

		// Substring match hits both the channel and its videos.
		const sub = await searchAll(db, 'block', 10);
		expect(sub.channels).toMatchObject([{ title: 'Numberblocks' }]);
		expect(sub.videos).toHaveLength(3);

		// In-channel search filters only that channel's videos.
		const scoped = await channelVideos(db, bluey.id, 10, 'episode 8');
		expect(scoped.videos).toHaveLength(1);
		expect(scoped.videos[0].title).toBe('bluey episode 8');

		// Wildcard characters are treated literally, not as SQL LIKE patterns.
		expect((await searchAll(db, '%', 10)).videos).toEqual([]);
		expect((await searchAll(db, '_', 10)).videos).toEqual([]);
		expect((await searchAll(db, '   ', 10)).videos).toEqual([]);

		// Removing a channel removes it from search results too.
		await removeChannel(db, bluey.id);
		expect((await searchAll(db, 'bluey', 10)).videos).toEqual([]);
	});
});
