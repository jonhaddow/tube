import { and, asc, eq, inArray, isNotNull, isNull, notInArray, sql } from 'drizzle-orm';
import type { DB } from './db/index.ts';
import { channel, playlist, playlistVideo, video } from './db/schema.ts';
import { IDS_PER_UPDATE, REFRESH_HOURS, chunk, notBannedVideo, searchPatterns } from './query.ts';
import type { YouTube } from './youtube.ts';

/** Cooldown after a failed playlist API call before public visits retry it. */
const ERROR_BACKOFF_MINUTES = 15;
/** A playlist upsert has 6 bound values; a playlist_video row has 3. */
const ROWS_PER_PLAYLIST_UPSERT = 15;
const ROWS_PER_PLAYLIST_VIDEO = 30;
/** Max pages of 50 items fetched when syncing a playlist on kids' visits (200 items, 4 API units). */
const MAX_PLAYLIST_PAGES = 4;
/** Max pages of 50 items fetched when a grown-up bans or refreshes a playlist (500 items). */
const MAX_BAN_PLAYLIST_PAGES = 10;
/** Total playlistItems pages per bulk-ban request (headroom under Workers' 50 subrequest limit). */
const BAN_SYNC_PAGE_BUDGET = 16;

/** Same check as `notBannedVideo` for queries that alias the video table as `v`. */
const notBannedVideoV = sql`(v.banned_at IS NULL AND NOT EXISTS (
	SELECT 1 FROM ${playlistVideo} bpv
	INNER JOIN ${playlist} bp ON bp.id = bpv.playlist_id
	WHERE bpv.video_id = v.id AND bp.banned_at IS NOT NULL
))`;

function isStale(checkedAt: string | null, now: Date) {
	if (!checkedAt) return true;
	const cutoff = new Date(now.getTime() - REFRESH_HOURS * 3_600_000).toISOString();
	return checkedAt < cutoff;
}

function shouldRetry(checkedAt: string | null, attemptedAt: string | null | undefined, now: Date) {
	if (attemptedAt) {
		const retryAfter = new Date(now.getTime() - ERROR_BACKOFF_MINUTES * 60_000).toISOString();
		if (attemptedAt >= retryAfter) return false;
	}
	return isStale(checkedAt, now);
}

/** Refreshes a channel's playlist list if never checked or stale (6h); keeps cached data on API error. */
export async function ensureChannelPlaylists(
	db: DB,
	yt: YouTube,
	c: { id: string; playlistsCheckedAt: string | null; playlistsAttemptedAt: string | null },
	now = new Date()
) {
	if (!shouldRetry(c.playlistsCheckedAt, c.playlistsAttemptedAt, now)) return;
	try {
		const items = await yt.playlists(c.id);
		const ids = items.map((p) => p.id);
		// Never prune banned playlists so their videos stay hidden even if YouTube drops them from the list.
		const stale = ids.length
			? and(eq(playlist.channelId, c.id), isNull(playlist.bannedAt), notInArray(playlist.id, ids))
			: and(eq(playlist.channelId, c.id), isNull(playlist.bannedAt));

		const rows = items.map((p, sortOrder) => ({
			id: p.id,
			channelId: c.id,
			title: p.title,
			thumb: p.thumb,
			itemCount: p.itemCount,
			sortOrder
		}));
		const upserts = [];
		for (let i = 0; i < rows.length; i += ROWS_PER_PLAYLIST_UPSERT) {
			upserts.push(
				db
					.insert(playlist)
					.values(rows.slice(i, i + ROWS_PER_PLAYLIST_UPSERT))
					.onConflictDoUpdate({
						target: playlist.id,
						set: {
							title: sql`excluded.title`,
							thumb: sql`excluded.thumb`,
							itemCount: sql`excluded.item_count`,
							sortOrder: sql`excluded.sort_order`
						},
						setWhere: sql`${playlist.title} != excluded.title OR ${playlist.thumb} IS NOT excluded.thumb OR ${playlist.itemCount} != excluded.item_count OR ${playlist.sortOrder} != excluded.sort_order`
					})
			);
		}

		await db.batch([
			db
				.delete(playlistVideo)
				.where(
					sql`${playlistVideo.playlistId} IN (SELECT ${playlist.id} FROM ${playlist} WHERE ${stale})`
				),
			db.delete(playlist).where(stale),
			...upserts,
			db
				.update(channel)
				.set({ playlistsCheckedAt: now.toISOString(), playlistsAttemptedAt: null })
				.where(eq(channel.id, c.id))
		]);
	} catch (e) {
		console.error('Playlist list sync failed', e);
		await db
			.update(channel)
			.set({ playlistsAttemptedAt: now.toISOString() })
			.where(eq(channel.id, c.id))
			.catch((err) => console.error('Failed to record playlist list backoff', err));
	}
}

/** A channel's unbanned playlists (optionally filtered by title), hiding checked playlists with no playable videos. */
export async function channelPlaylists(db: DB, channelId: string, query = '') {
	const patterns = searchPatterns(query);
	const playableCount = sql<number>`(
		SELECT COUNT(*)
		FROM ${playlistVideo} pv
		INNER JOIN ${video} v ON v.id = pv.video_id
		INNER JOIN ${channel} c ON c.id = v.channel_id
		WHERE pv.playlist_id = "tube_playlist"."id" AND ${notBannedVideoV}
	)`;
	const firstVideoId = sql<string | null>`(
		SELECT pv.video_id
		FROM ${playlistVideo} pv
		INNER JOIN ${video} v ON v.id = pv.video_id
		INNER JOIN ${channel} c ON c.id = v.channel_id
		WHERE pv.playlist_id = "tube_playlist"."id" AND ${notBannedVideoV}
		ORDER BY pv.position ASC
		LIMIT 1
	)`;

	const rows = await db
		.select({
			id: playlist.id,
			title: playlist.title,
			thumb: playlist.thumb,
			itemCount: playlist.itemCount,
			checkedAt: playlist.checkedAt,
			playableCount,
			firstVideoId
		})
		.from(playlist)
		.where(
			and(
				eq(playlist.channelId, channelId),
				isNull(playlist.bannedAt),
				...patterns.map((p) => sql`${playlist.title} LIKE ${p} ESCAPE '\\'`)
			)
		)
		.orderBy(asc(playlist.sortOrder));

	return rows
		.filter((r) => r.checkedAt === null || r.playableCount > 0)
		.map((r) => ({
			id: r.id,
			title: r.title,
			thumb: r.firstVideoId ? `https://i.ytimg.com/vi/${r.firstVideoId}/hqdefault.jpg` : r.thumb,
			count: r.checkedAt !== null ? r.playableCount : r.itemCount
		}));
}

/** Every playlist on a channel (allowed and banned) for the grown-ups' page. */
export async function parentChannelPlaylists(db: DB, channelId: string, query = '') {
	const patterns = searchPatterns(query);
	const syncedCount = sql<number>`(
		SELECT COUNT(*)
		FROM ${playlistVideo} pv
		INNER JOIN ${video} v ON v.id = pv.video_id
		WHERE pv.playlist_id = "tube_playlist"."id"
	)`;
	const firstVideoId = sql<string | null>`(
		SELECT pv.video_id
		FROM ${playlistVideo} pv
		INNER JOIN ${video} v ON v.id = pv.video_id
		WHERE pv.playlist_id = "tube_playlist"."id"
		ORDER BY pv.position ASC
		LIMIT 1
	)`;

	const rows = await db
		.select({
			id: playlist.id,
			title: playlist.title,
			thumb: playlist.thumb,
			itemCount: playlist.itemCount,
			checkedAt: playlist.checkedAt,
			bannedAt: playlist.bannedAt,
			syncedCount,
			firstVideoId
		})
		.from(playlist)
		.where(
			and(
				eq(playlist.channelId, channelId),
				...patterns.map((p) => sql`${playlist.title} LIKE ${p} ESCAPE '\\'`)
			)
		)
		.orderBy(asc(playlist.sortOrder));

	return rows.map((r) => ({
		id: r.id,
		title: r.title,
		thumb: r.firstVideoId ? `https://i.ytimg.com/vi/${r.firstVideoId}/hqdefault.jpg` : r.thumb,
		count: r.checkedAt !== null ? r.syncedCount : r.itemCount,
		checkedAt: r.checkedAt,
		bannedAt: r.bannedAt
	}));
}

/** A channel's playlist, only if the channel is on the allowlist and the playlist isn't banned. */
export async function getPlaylist(db: DB, channelId: string, playlistId: string) {
	const [p] = await db
		.select({
			id: playlist.id,
			title: playlist.title,
			checkedAt: playlist.checkedAt,
			attemptedAt: playlist.attemptedAt,
			channelId: channel.id,
			channelTitle: channel.title,
			avatar: channel.avatar,
			fetchingOlder: sql<boolean>`${channel.olderPage} IS NOT NULL`.mapWith(Boolean)
		})
		.from(playlist)
		.innerJoin(channel, eq(playlist.channelId, channel.id))
		.where(
			and(eq(playlist.id, playlistId), eq(playlist.channelId, channelId), isNull(playlist.bannedAt))
		);
	return p ?? null;
}

/** An allowed channel's unbanned playlist containing `videoId`, for returning from the player. */
export async function getVideoPlaylist(db: DB, videoId: string, playlistId: string) {
	const [p] = await db
		.select({ id: playlist.id, title: playlist.title, channelId: channel.id })
		.from(playlist)
		.innerJoin(channel, eq(playlist.channelId, channel.id))
		.innerJoin(
			playlistVideo,
			and(eq(playlistVideo.playlistId, playlist.id), eq(playlistVideo.videoId, videoId))
		)
		.where(and(eq(playlist.id, playlistId), isNull(playlist.bannedAt)));
	return p ?? null;
}

type SyncItemsResult = { ok: boolean; pages: number; truncated: boolean };

async function syncPlaylistItems(
	db: DB,
	yt: YouTube,
	playlistId: string,
	now: Date,
	maxPages: number
): Promise<SyncItemsResult> {
	let pages = 0;
	let truncated = false;
	try {
		const seen = new Set<string>();
		let page: string | null = null;
		for (let i = 0; i < maxPages; i++) {
			const res = await yt.playlistItems(playlistId, page);
			pages++;
			for (const id of res.videoIds) seen.add(id);
			if (!res.next) break;
			page = res.next;
			if (i === maxPages - 1) truncated = true;
		}

		const nextIds = [...seen];
		const existing = await db
			.select({ videoId: playlistVideo.videoId })
			.from(playlistVideo)
			.where(eq(playlistVideo.playlistId, playlistId))
			.orderBy(asc(playlistVideo.position));
		const unchanged =
			existing.length === nextIds.length && existing.every((r, i) => r.videoId === nextIds[i]);
		const updatePlaylist = db
			.update(playlist)
			.set({ checkedAt: now.toISOString(), attemptedAt: null })
			.where(eq(playlist.id, playlistId));

		if (unchanged) {
			await updatePlaylist;
		} else {
			const rows = nextIds.map((videoId, position) => ({ playlistId, videoId, position }));
			const inserts = [];
			for (let i = 0; i < rows.length; i += ROWS_PER_PLAYLIST_VIDEO) {
				inserts.push(db.insert(playlistVideo).values(rows.slice(i, i + ROWS_PER_PLAYLIST_VIDEO)));
			}
			await db.batch([
				db.delete(playlistVideo).where(eq(playlistVideo.playlistId, playlistId)),
				...inserts,
				updatePlaylist
			]);
		}
		return { ok: true, pages, truncated };
	} catch (e) {
		console.error('Playlist items sync failed', e);
		await db
			.update(playlist)
			.set({ attemptedAt: now.toISOString() })
			.where(eq(playlist.id, playlistId))
			.catch((err) => console.error('Failed to record playlist items backoff', err));
		return { ok: false, pages, truncated: false };
	}
}

/** Refreshes a playlist's items (up to 200) if never checked or stale (6h); keeps cached items on API error. */
export async function ensurePlaylistItems(
	db: DB,
	yt: YouTube,
	p: { id: string; checkedAt: string | null; attemptedAt: string | null },
	now = new Date()
) {
	if (!shouldRetry(p.checkedAt, p.attemptedAt, now)) return;
	await syncPlaylistItems(db, yt, p.id, now, MAX_PLAYLIST_PAGES);
}

/** Bans one or more playlists on a channel and fetches their items (up to a subrequest budget). */
export async function banPlaylists(
	db: DB,
	yt: YouTube,
	channelId: string,
	playlistIds: string[],
	now = new Date()
) {
	const unique = [...new Set(playlistIds.filter(Boolean))];
	const result = { banned: 0, synced: 0, failedSync: 0, pendingSync: 0, truncated: 0 };
	if (!unique.length) return result;

	const target: { id: string; checkedAt: string | null; bannedAt: string | null }[] = [];
	for (const batch of chunk(unique, IDS_PER_UPDATE)) {
		const found = await db
			.select({ id: playlist.id, checkedAt: playlist.checkedAt, bannedAt: playlist.bannedAt })
			.from(playlist)
			.where(and(eq(playlist.channelId, channelId), inArray(playlist.id, batch)));
		target.push(...found);
	}
	if (!target.length) return result;

	const stamp = now.toISOString();
	const newlyBannedIds = new Set<string>();
	for (const batch of chunk(
		target.map((p) => p.id),
		IDS_PER_UPDATE
	)) {
		const updated = await db
			.update(playlist)
			.set({ bannedAt: stamp })
			.where(
				and(
					eq(playlist.channelId, channelId),
					inArray(playlist.id, batch),
					isNull(playlist.bannedAt)
				)
			)
			.returning({ id: playlist.id });
		for (const row of updated) newlyBannedIds.add(row.id);
	}
	result.banned = newlyBannedIds.size;

	let pagesLeft = BAN_SYNC_PAGE_BUDGET;
	let consecutiveFailures = 0;
	for (const p of target) {
		if (!newlyBannedIds.has(p.id) || !isStale(p.checkedAt, now)) continue;
		if (pagesLeft <= 0 || consecutiveFailures >= 2) {
			result.pendingSync++;
			continue;
		}
		const res = await syncPlaylistItems(
			db,
			yt,
			p.id,
			now,
			Math.min(MAX_BAN_PLAYLIST_PAGES, pagesLeft)
		);
		pagesLeft -= res.pages;
		if (res.ok) {
			consecutiveFailures = 0;
			result.synced++;
			if (res.truncated) result.truncated++;
		} else {
			consecutiveFailures++;
			result.failedSync++;
		}
	}
	return result;
}

/** Unbans one or more playlists on a channel. Returns how many matched. */
export async function unbanPlaylists(db: DB, channelId: string, playlistIds: string[]) {
	const unique = [...new Set(playlistIds.filter(Boolean))];
	let unbanned = 0;
	for (const batch of chunk(unique, IDS_PER_UPDATE)) {
		const updated = await db
			.update(playlist)
			.set({ bannedAt: null })
			.where(
				and(
					eq(playlist.channelId, channelId),
					inArray(playlist.id, batch),
					isNotNull(playlist.bannedAt)
				)
			)
			.returning({ id: playlist.id });
		unbanned += updated.length;
	}
	return unbanned;
}

/** Forces a fresh item sync for a playlist on the given channel (used after partial/failed bulk bans). */
export async function syncChannelPlaylist(
	db: DB,
	yt: YouTube,
	channelId: string,
	playlistId: string,
	now = new Date()
) {
	const [p] = await db
		.select({ id: playlist.id })
		.from(playlist)
		.where(and(eq(playlist.id, playlistId), eq(playlist.channelId, channelId)));
	if (!p) return null;
	return syncPlaylistItems(db, yt, p.id, now, MAX_BAN_PLAYLIST_PAGES);
}

/** Playable videos in an unbanned playlist (only allowed, unbanned non-Shorts), in playlist order. */
export async function playlistVideos(db: DB, playlistId: string, limit: number, query = '') {
	const patterns = searchPatterns(query);
	const rows = await db
		.select({
			id: video.id,
			title: video.title,
			publishedAt: video.publishedAt,
			seconds: video.seconds
		})
		.from(playlistVideo)
		.innerJoin(playlist, eq(playlistVideo.playlistId, playlist.id))
		.innerJoin(video, eq(playlistVideo.videoId, video.id))
		.innerJoin(channel, eq(video.channelId, channel.id))
		.where(
			and(
				eq(playlistVideo.playlistId, playlistId),
				isNull(playlist.bannedAt),
				notBannedVideo,
				...patterns.map((p) => sql`${video.title} LIKE ${p} ESCAPE '\\'`)
			)
		)
		.orderBy(asc(playlistVideo.position))
		.limit(limit + 1);
	return { videos: rows.slice(0, limit), more: rows.length > limit };
}
