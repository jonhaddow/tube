import { sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import {
	addChannel,
	allowedVideoIds,
	channelVideos,
	getChannel,
	getVideo,
	kidsChannels,
	listChannels,
	parentChannelVideos,
	removeChannel,
	searchAll,
	setVideoBanned
} from './channels.ts';
import {
	banPlaylists,
	channelPlaylists,
	ensureChannelPlaylists,
	ensurePlaylistItems,
	getPlaylist,
	getVideoPlaylist,
	parentChannelPlaylists,
	playlistVideos,
	syncChannelPlaylist,
	unbanPlaylists
} from './playlists.ts';
import { sync, syncIfDue } from './sync.ts';
import { fakeYoutube } from './fake-youtube.ts';
import { testDb } from './test-db.ts';
import type { ChannelInfo, YouTube } from './youtube.ts';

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

	it('syncs channel playlists on demand, filters to allowed non-Short videos, and cleans up on remove', async () => {
		const db = await testDb();
		const bluey = info('bluey', 'Bluey');
		await addChannel(db, fakeYoutube, bluey, new Date('2026-11-10T08:00:00Z'));

		const c = (await getChannel(db, bluey.id))!;
		await ensureChannelPlaylists(db, fakeYoutube, c, new Date('2026-11-10T08:05:00Z'));

		const lists = await channelPlaylists(db, bluey.id);
		expect(lists).toMatchObject([
			{ title: 'Best of Bluey', count: 2 },
			{ title: 'Bluey Specials', count: 1 }
		]);
		expect(await channelPlaylists(db, bluey.id, 'special')).toMatchObject([
			{ title: 'Bluey Specials' }
		]);

		// Sync a playlist that also contains a disallowed / Short video id: only allowed videos appear.
		const ytWithExtra: YouTube = {
			...fakeYoutube,
			async playlistItems(id) {
				const base = await fakeYoutube.playlistItems(id);
				return { videoIds: [...base.videoIds, 'disallowed1', base.videoIds[0]], next: null };
			}
		};
		const pl = (await getPlaylist(db, bluey.id, lists[0].id))!;
		await ensurePlaylistItems(db, ytWithExtra, pl, new Date('2026-11-10T08:06:00Z'));

		const { videos } = await playlistVideos(db, pl.id, 10);
		expect(videos.map((v) => v.title)).toEqual(['bluey episode 9', 'bluey episode 8']);

		// Player playlist return resolves cross-channel playlists on allowed channels too.
		const other = info('blocks', 'Blocks');
		await addChannel(db, fakeYoutube, other, new Date('2026-11-10T08:06:00Z'));
		expect(await getVideoPlaylist(db, videos[0].id, pl.id)).toEqual({
			id: pl.id,
			title: 'Best of Bluey',
			channelId: bluey.id
		});
		expect(await getVideoPlaylist(db, 'not-in-playlist', pl.id)).toBeNull();

		// Searching inside a playlist filters by title.
		const filtered = await playlistVideos(db, pl.id, 10, 'episode 8');
		expect(filtered.videos.map((v) => v.title)).toEqual(['bluey episode 8']);

		// Freshness cache (6h): repeat calls within 6 hours do not call YouTube again.
		const throwingYt: YouTube = {
			...fakeYoutube,
			async playlists() {
				throw new Error('should not be called');
			},
			async playlistItems() {
				throw new Error('should not be called');
			}
		};
		const freshChannel = (await getChannel(db, bluey.id))!;
		const freshPl = (await getPlaylist(db, bluey.id, pl.id))!;
		await ensureChannelPlaylists(db, throwingYt, freshChannel, new Date('2026-11-10T10:00:00Z'));
		await ensurePlaylistItems(db, throwingYt, freshPl, new Date('2026-11-10T10:00:00Z'));

		// After 6h, API errors keep cached playlists and items intact and set a 15-min backoff.
		await ensureChannelPlaylists(db, throwingYt, freshChannel, new Date('2026-11-10T16:00:00Z'));
		await ensurePlaylistItems(db, throwingYt, freshPl, new Date('2026-11-10T16:00:00Z'));
		expect(await channelPlaylists(db, bluey.id)).toHaveLength(2);
		expect((await playlistVideos(db, pl.id, 10)).videos).toHaveLength(2);

		let retried = 0;
		const countingYt: YouTube = {
			...fakeYoutube,
			async playlists() {
				retried++;
				return fakeYoutube.playlists(bluey.id);
			},
			async playlistItems(id, page) {
				retried++;
				return fakeYoutube.playlistItems(id, page);
			}
		};
		const backedOffCh = (await getChannel(db, bluey.id))!;
		const backedOffPl = (await getPlaylist(db, bluey.id, pl.id))!;
		await ensureChannelPlaylists(db, countingYt, backedOffCh, new Date('2026-11-10T16:05:00Z'));
		await ensurePlaylistItems(db, countingYt, backedOffPl, new Date('2026-11-10T16:05:00Z'));
		expect(retried).toBe(0);
		await ensureChannelPlaylists(db, countingYt, backedOffCh, new Date('2026-11-10T16:16:00Z'));
		await ensurePlaylistItems(db, countingYt, backedOffPl, new Date('2026-11-10T16:16:00Z'));
		expect(retried).toBe(2);
		expect((await getChannel(db, bluey.id))!.playlistsAttemptedAt).toBeNull();
		expect((await getPlaylist(db, bluey.id, pl.id))!.attemptedAt).toBeNull();

		// A checked playlist with zero playable videos is hidden from the channel's list.
		const emptyYt: YouTube = {
			...fakeYoutube,
			async playlistItems() {
				return { videoIds: ['short-only-1'], next: null };
			}
		};
		const pl2 = (await getPlaylist(db, bluey.id, lists[1].id))!;
		await ensurePlaylistItems(db, emptyYt, pl2, new Date('2026-11-10T08:07:00Z'));
		expect((await channelPlaylists(db, bluey.id)).map((p) => p.title)).toEqual(['Best of Bluey']);

		// Stale refresh prunes playlists deleted on YouTube (and their playlist_video rows).
		const prunedYt: YouTube = {
			...fakeYoutube,
			async playlists() {
				return [];
			}
		};
		await ensureChannelPlaylists(db, prunedYt, freshChannel, new Date('2026-11-10T16:00:00Z'));
		expect(await channelPlaylists(db, bluey.id)).toEqual([]);
		expect((await playlistVideos(db, pl.id, 10)).videos).toEqual([]);

		// Removing the channel cleans up playlists and playlist videos too.
		await ensureChannelPlaylists(
			db,
			fakeYoutube,
			(await getChannel(db, bluey.id))!,
			new Date('2026-11-11T00:00:00Z')
		);
		await removeChannel(db, bluey.id);
		expect(await getPlaylist(db, bluey.id, pl.id)).toBeNull();
		expect((await playlistVideos(db, pl.id, 10)).videos).toEqual([]);
	});

	it('bans and unbans individual videos across all kids queries and survives sync', async () => {
		const db = await testDb();
		const bluey = info('bluey', 'Bluey');
		const other = info('blocks', 'Blocks');
		const t0 = new Date('2026-11-10T08:00:00Z');
		await addChannel(db, fakeYoutube, bluey, t0);
		await addChannel(db, fakeYoutube, other, t0);

		const c = (await getChannel(db, bluey.id))!;
		await ensureChannelPlaylists(db, fakeYoutube, c, t0);
		const [pl] = await channelPlaylists(db, bluey.id);
		await ensurePlaylistItems(db, fakeYoutube, (await getPlaylist(db, bluey.id, pl.id))!, t0);

		const all = (await channelVideos(db, bluey.id, 10)).videos;
		expect(all).toHaveLength(3);
		const [ep9, ep8, ep7] = all;

		// Cross-channel ban is rejected.
		expect(await setVideoBanned(db, other.id, ep9.id, true, t0)).toBe(false);
		expect(await getVideo(db, ep9.id)).not.toBeNull();

		// Ban ep9: hidden everywhere on the kids' side.
		expect(await setVideoBanned(db, bluey.id, ep9.id, true, t0)).toBe(true);
		expect(await getVideo(db, ep9.id)).toBeNull();
		expect(await allowedVideoIds(db, [ep9.id, ep8.id, ep7.id, 'missing'])).toEqual([
			ep8.id,
			ep7.id
		]);
		expect((await channelVideos(db, bluey.id, 10)).videos.map((v) => v.id)).toEqual([
			ep8.id,
			ep7.id
		]);
		expect((await searchAll(db, 'bluey episode 9', 10)).videos).toEqual([]);
		expect((await playlistVideos(db, pl.id, 10)).videos.map((v) => v.id)).toEqual([ep8.id]);
		expect((await channelPlaylists(db, bluey.id))[0]).toMatchObject({
			count: 1,
			thumb: `https://i.ytimg.com/vi/${ep8.id}/hqdefault.jpg`
		});

		// Grown-ups still see it with accurate counts.
		const listed = (await listChannels(db)).find((r) => r.id === bluey.id)!;
		expect(listed).toMatchObject({ videos: 2, bannedVideos: 1, bannedPlaylists: 0 });
		const bannedView = await parentChannelVideos(db, bluey.id, 10, { show: 'banned' });
		expect(bannedView.counts).toEqual({ all: 3, allowed: 2, banned: 1 });
		expect(bannedView.videos.map((v) => v.id)).toEqual([ep9.id]);

		// Syncing newest videos again keeps it banned.
		await sync(db, fakeYoutube, new Date('2026-11-10T16:00:00Z'));
		expect(await getVideo(db, ep9.id)).toBeNull();

		// Banning all remaining videos hides the channel from the kids' home page.
		for (const v of (await channelVideos(db, bluey.id, 20)).videos) {
			await setVideoBanned(db, bluey.id, v.id, true, t0);
		}
		expect((await kidsChannels(db)).map((ch) => ch.title)).toEqual(['Blocks']);

		// Unbanning ep9 restores it and the channel.
		expect(await setVideoBanned(db, bluey.id, ep9.id, false, t0)).toBe(true);
		expect(await getVideo(db, ep9.id)).not.toBeNull();
		expect((await kidsChannels(db)).map((ch) => ch.title)).toEqual(['Blocks', 'Bluey']);
	});

	it('bans and unbans playlists in bulk, preserves manual bans, and hides newly synced videos', async () => {
		const db = await testDb();
		const bluey = info('bluey', 'Bluey');
		const other = info('blocks', 'Blocks');
		const t0 = new Date('2026-11-10T08:00:00Z');
		await addChannel(db, fakeYoutube, bluey, t0);
		await addChannel(db, fakeYoutube, other, t0);

		const c = (await getChannel(db, bluey.id))!;
		await ensureChannelPlaylists(db, fakeYoutube, c, t0);
		const plList = await parentChannelPlaylists(db, bluey.id);
		const [bestOf, specials] = plList;

		const [ep9, ep8, ep7] = (await channelVideos(db, bluey.id, 10)).videos;

		// Manually ban ep9 before banning the playlist containing ep9 and ep8.
		await setVideoBanned(db, bluey.id, ep9.id, true, t0);

		// Also include an older video (not yet in D1) in the Specials playlist.
		const ytWithOlder: YouTube = {
			...fakeYoutube,
			async playlistItems(id) {
				if (id === specials.id) {
					return { videoIds: [ep7.id, 'bluey--3vvv'], next: null };
				}
				return fakeYoutube.playlistItems(id);
			}
		};

		// Cross-channel ban is ignored.
		expect(await banPlaylists(db, ytWithOlder, other.id, [bestOf.id], t0)).toMatchObject({
			banned: 0
		});

		// Bulk ban both playlists at once (neither has been synced yet).
		const res = await banPlaylists(db, ytWithOlder, bluey.id, [bestOf.id, specials.id], t0);
		expect(res).toEqual({
			banned: 2,
			synced: 2,
			failedSync: 0,
			pendingSync: 0,
			truncated: 0
		});

		// Both playlists and all their videos are hidden from kids.
		expect(await channelPlaylists(db, bluey.id)).toEqual([]);
		expect(await getPlaylist(db, bluey.id, bestOf.id)).toBeNull();
		expect(await getVideoPlaylist(db, ep8.id, bestOf.id)).toBeNull();
		expect((await playlistVideos(db, bestOf.id, 10)).videos).toEqual([]);
		expect((await channelVideos(db, bluey.id, 10)).videos).toEqual([]);
		expect(await getVideo(db, ep8.id)).toBeNull();

		// Grown-ups see banned playlists and which playlist hides each video.
		const listed = (await listChannels(db)).find((r) => r.id === bluey.id)!;
		expect(listed).toMatchObject({ videos: 0, bannedVideos: 3, bannedPlaylists: 2 });
		const parentVids = await parentChannelVideos(db, bluey.id, 10, { show: 'banned' });
		expect(parentVids.videos.find((v) => v.id === ep8.id)?.bannedPlaylists).toEqual([
			'Best of Bluey'
		]);

		// Older page sync brings in 'bluey--3vvv', which is already in banned Specials -> stays hidden.
		await sync(db, fakeYoutube, new Date('2026-11-10T08:10:00Z'));
		expect(await getVideo(db, 'bluey--3vvv')).toBeNull();

		// Refreshing playlists when YouTube omits banned ones must NOT prune them.
		const emptyListsYt: YouTube = {
			...fakeYoutube,
			async playlists() {
				return [];
			}
		};
		await ensureChannelPlaylists(db, emptyListsYt, c, new Date('2026-11-11T00:00:00Z'));
		expect((await parentChannelPlaylists(db, bluey.id)).filter((p) => p.bannedAt)).toHaveLength(2);

		// Re-banning already banned playlists reports 0 newly banned; unbanning only counts banned ones.
		expect(
			await banPlaylists(db, ytWithOlder, bluey.id, [bestOf.id, specials.id], t0)
		).toMatchObject({ banned: 0, synced: 0 });

		// Unbanning Best of Bluey restores ep8, keeps ep9 manually banned and ep7 banned via Specials.
		expect(await unbanPlaylists(db, bluey.id, [bestOf.id])).toBe(1);
		expect(await unbanPlaylists(db, bluey.id, [bestOf.id])).toBe(0);
		expect(await getVideo(db, ep8.id)).not.toBeNull();
		expect(await getVideo(db, ep9.id)).toBeNull();
		expect(await getVideo(db, ep7.id)).toBeNull();
		expect((await channelPlaylists(db, bluey.id)).map((p) => p.title)).toEqual(['Best of Bluey']);
	});

	it('still bans a playlist when YouTube fails and lets grown-ups sync items later', async () => {
		const db = await testDb();
		const bluey = info('bluey', 'Bluey');
		const t0 = new Date('2026-11-10T08:00:00Z');
		await addChannel(db, fakeYoutube, bluey, t0);
		await ensureChannelPlaylists(db, fakeYoutube, (await getChannel(db, bluey.id))!, t0);
		const [bestOf] = await parentChannelPlaylists(db, bluey.id);

		const failingYt: YouTube = {
			...fakeYoutube,
			async playlistItems() {
				throw new Error('YouTube 503');
			}
		};
		const res = await banPlaylists(db, failingYt, bluey.id, [bestOf.id], t0);
		expect(res).toMatchObject({ banned: 1, synced: 0, failedSync: 1 });
		expect(await getPlaylist(db, bluey.id, bestOf.id)).toBeNull();
		expect((await parentChannelPlaylists(db, bluey.id))[0].checkedAt).toBeNull();

		// Retry item sync via syncChannelPlaylist.
		const synced = await syncChannelPlaylist(db, fakeYoutube, bluey.id, bestOf.id, t0);
		expect(synced).toMatchObject({ ok: true, truncated: false });
		expect((await channelVideos(db, bluey.id, 10)).videos).toHaveLength(1);
	});

	it('skips DB writes for unchanged videos, playlists, and playlist items on refresh', async () => {
		const db = await testDb();
		const totalChanges = async () =>
			(await db.all<{ n: number }>(sql`select total_changes() as n`))[0].n;
		const bluey = info('bluey', 'Bluey');
		const t0 = new Date('2026-11-10T08:00:00Z');
		const t1 = new Date('2026-11-10T15:00:00Z');
		await addChannel(db, fakeYoutube, bluey, t0);
		await sync(db, fakeYoutube, new Date('2026-11-10T08:05:00Z'));
		await ensureChannelPlaylists(db, fakeYoutube, (await getChannel(db, bluey.id))!, t0);
		const [pl] = await channelPlaylists(db, bluey.id);
		await ensurePlaylistItems(db, fakeYoutube, (await getPlaylist(db, bluey.id, pl.id))!, t0);

		// Refreshing unchanged videos after 6h only updates channel.checkedAt (1 row).
		const beforeSync = await totalChanges();
		await sync(db, fakeYoutube, t1);
		expect(await totalChanges()).toBe(beforeSync + 1);

		// Refreshing unchanged channel playlists after 6h only updates channel.playlistsCheckedAt (1 row).
		const beforeLists = await totalChanges();
		await ensureChannelPlaylists(db, fakeYoutube, (await getChannel(db, bluey.id))!, t1);
		expect(await totalChanges()).toBe(beforeLists + 1);

		// Refreshing unchanged playlist items after 6h only updates playlist.checkedAt (1 row).
		const beforeItems = await totalChanges();
		await ensurePlaylistItems(db, fakeYoutube, (await getPlaylist(db, bluey.id, pl.id))!, t1);
		expect(await totalChanges()).toBe(beforeItems + 1);

		// When a playlist's items actually change, it rewrites them.
		const changedYt: YouTube = {
			...fakeYoutube,
			async playlistItems(id) {
				const base = await fakeYoutube.playlistItems(id);
				return { videoIds: [...base.videoIds].reverse(), next: null };
			}
		};
		const t2 = new Date('2026-11-10T22:00:00Z');
		await ensurePlaylistItems(db, changedYt, (await getPlaylist(db, bluey.id, pl.id))!, t2);
		expect((await playlistVideos(db, pl.id, 10)).videos.map((v) => v.title)).toEqual([
			'bluey episode 8',
			'bluey episode 9'
		]);
	});

	it('continues syncing other due channels when one fails and advances its checkedAt', async () => {
		const db = await testDb();
		const a = info('alpha', 'Alpha');
		const b = info('beta', 'Beta');
		const t0 = new Date('2026-11-10T00:00:00Z');
		await addChannel(db, fakeYoutube, a, t0);
		await addChannel(db, fakeYoutube, b, new Date('2026-11-10T00:01:00Z'));
		await sync(db, fakeYoutube, new Date('2026-11-10T00:05:00Z'));

		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		try {
			const failingYt: YouTube = {
				...fakeYoutube,
				async uploads(channelId, pageToken) {
					if (channelId === a.id) throw new Error('YouTube 503');
					return fakeYoutube.uploads(channelId, pageToken);
				}
			};

			const t1 = new Date('2026-11-10T07:00:00Z');
			expect(await sync(db, failingYt, t1)).toEqual(['Beta: newest']);
			expect(errorSpy).toHaveBeenCalledTimes(1);

			// Alpha's checkedAt moved forward, so it isn't retried immediately on the next run.
			expect((await getChannel(db, a.id))?.checkedAt).toBe(t1.toISOString());
			expect(await sync(db, failingYt, new Date('2026-11-10T07:10:00Z'))).toEqual([]);
		} finally {
			errorSpy.mockRestore();
		}
	});

	it('skips a failing backfill channel for the current run without starving others', async () => {
		const db = await testDb();
		const a = info('alpha', 'Alpha');
		const b = info('beta', 'Beta');
		await addChannel(db, fakeYoutube, a, new Date('2026-11-10T08:00:00Z'));
		await addChannel(db, fakeYoutube, b, new Date('2026-11-10T08:01:00Z'));

		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		try {
			const failingYt: YouTube = {
				...fakeYoutube,
				async uploads(channelId, pageToken) {
					if (channelId === a.id) throw new Error('YouTube 500');
					return fakeYoutube.uploads(channelId, pageToken);
				}
			};

			// Alpha fails backfill once and is skipped for the rest of this run; Beta finishes.
			expect(await sync(db, failingYt, new Date('2026-11-10T08:05:00Z'))).toEqual([
				'Beta: older',
				'Beta: older'
			]);
			expect(errorSpy).toHaveBeenCalledTimes(1);
			expect(await listChannels(db)).toMatchObject([
				{ title: 'Alpha', videos: 3, fetchingOlder: true },
				{ title: 'Beta', videos: 9, fetchingOlder: false }
			]);

			// Once YouTube recovers, Alpha still finishes its backfill on a later run.
			expect(await sync(db, fakeYoutube, new Date('2026-11-10T08:15:00Z'))).toEqual([
				'Alpha: older',
				'Alpha: older'
			]);
			expect(await listChannels(db)).toMatchObject([
				{ title: 'Alpha', videos: 9, fetchingOlder: false },
				{ title: 'Beta', videos: 9, fetchingOlder: false }
			]);
		} finally {
			errorSpy.mockRestore();
		}
	});
});
