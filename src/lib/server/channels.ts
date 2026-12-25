import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, notInArray, sql } from 'drizzle-orm';
import type { DB } from './db/index.ts';
import { channel, playlist, playlistVideo, syncState, video } from './db/schema.ts';
import type { ChannelInfo, VideoInfo, YouTube } from './youtube.ts';

/** Visits start a sync at most this often. */
const SYNC_EVERY_MINUTES = 10;
/** How often a channel's newest videos are fetched again. */
const REFRESH_HOURS = 6;
/** Cooldown after a failed playlist API call before public visits retry it. */
const ERROR_BACKOFF_MINUTES = 15;
/** Pages of 50 videos per sync: each is two YouTube calls and a few D1 queries. */
const PAGES_PER_SYNC = 5;
/** D1 allows 100 bound values per query; a video row has 5. */
const ROWS_PER_INSERT = 20;
/** A playlist upsert has 6 bound values; a playlist_video row has 3. */
const ROWS_PER_PLAYLIST_UPSERT = 15;
const ROWS_PER_PLAYLIST_VIDEO = 30;
/** Max pages of 50 items fetched when syncing a playlist on kids' visits (200 items, 4 API units). */
const MAX_PLAYLIST_PAGES = 4;
/** Max pages of 50 items fetched when a grown-up bans or refreshes a playlist (500 items). */
const MAX_BAN_PLAYLIST_PAGES = 10;
/** Total playlistItems pages per bulk-ban request (headroom under Workers' 50 subrequest limit). */
const BAN_SYNC_PAGE_BUDGET = 16;
/** Max ids per IN (...) clause to stay under D1's 100 bound values limit. */
const IDS_PER_UPDATE = 90;
/** Cap search tokens so queries stay well under D1's bound-value limit. */
const MAX_SEARCH_WORDS = 6;
const MAX_SEARCH_LENGTH = 100;

/** True when a video isn't banned directly or via any banned playlist. */
const notBannedVideo = sql`(${video.bannedAt} IS NULL AND NOT EXISTS (
	SELECT 1 FROM ${playlistVideo} bpv
	INNER JOIN ${playlist} bp ON bp.id = bpv.playlist_id
	WHERE bpv.video_id = ${video.id} AND bp.banned_at IS NOT NULL
))`;

/** Same check for queries that alias the video table as `v`. */
const notBannedVideoV = sql`(v.banned_at IS NULL AND NOT EXISTS (
	SELECT 1 FROM ${playlistVideo} bpv
	INNER JOIN ${playlist} bp ON bp.id = bpv.playlist_id
	WHERE bpv.video_id = v.id AND bp.banned_at IS NOT NULL
))`;

function chunk<T>(items: T[], size: number): T[][] {
	const out: T[][] = [];
	for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
	return out;
}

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

/** Splits a query into escaped SQL LIKE patterns (all words must match). */
function searchPatterns(query: string): string[] {
	return query
		.trim()
		.slice(0, MAX_SEARCH_LENGTH)
		.split(/\s+/)
		.filter(Boolean)
		.slice(0, MAX_SEARCH_WORDS)
		.map((w) => `%${w.replace(/[\\%_]/g, '\\$&')}%`);
}

/** The channels the kids see, A to Z: those with unbanned videos so far (optionally filtered by title). */
export function kidsChannels(db: DB, query = '') {
	const patterns = searchPatterns(query);
	return db
		.select({ id: channel.id, title: channel.title, avatar: channel.avatar })
		.from(channel)
		.where(
			and(
				sql`EXISTS (SELECT 1 FROM ${video} WHERE ${video.channelId} = ${channel.id} AND ${notBannedVideo})`,
				...patterns.map((p) => sql`${channel.title} LIKE ${p} ESCAPE '\\'`)
			)
		)
		.orderBy(sql`${channel.title} COLLATE NOCASE`);
}

/** Every channel, A to Z, with allowed/banned video and playlist counts (for the grown-ups' page). */
export function listChannels(db: DB) {
	return db
		.select({
			id: channel.id,
			title: channel.title,
			handle: channel.handle,
			avatar: channel.avatar,
			fetchingOlder: sql<boolean>`${channel.olderPage} IS NOT NULL`.mapWith(Boolean),
			videos:
				sql<number>`COALESCE(SUM(CASE WHEN ${video.id} IS NOT NULL AND ${notBannedVideo} THEN 1 ELSE 0 END), 0)`.mapWith(
					Number
				),
			bannedVideos:
				sql<number>`COALESCE(SUM(CASE WHEN ${video.id} IS NOT NULL AND NOT ${notBannedVideo} THEN 1 ELSE 0 END), 0)`.mapWith(
					Number
				),
			bannedPlaylists:
				sql<number>`(SELECT COUNT(*) FROM ${playlist} bp WHERE bp.channel_id = ${channel.id} AND bp.banned_at IS NOT NULL)`.mapWith(
					Number
				)
		})
		.from(channel)
		.leftJoin(video, eq(video.channelId, channel.id))
		.groupBy(channel.id)
		.orderBy(sql`${channel.title} COLLATE NOCASE`);
}

export async function getChannel(db: DB, id: string) {
	const [c] = await db.select().from(channel).where(eq(channel.id, id));
	return c ?? null;
}

/** A channel's newest `limit` unbanned videos (optionally filtered by title), and whether there are more. */
export async function channelVideos(db: DB, channelId: string, limit: number, query = '') {
	const patterns = searchPatterns(query);
	const rows = await db
		.select({
			id: video.id,
			title: video.title,
			publishedAt: video.publishedAt,
			seconds: video.seconds
		})
		.from(video)
		.where(
			and(
				eq(video.channelId, channelId),
				notBannedVideo,
				...patterns.map((p) => sql`${video.title} LIKE ${p} ESCAPE '\\'`)
			)
		)
		.orderBy(desc(video.publishedAt))
		.limit(limit + 1);
	return { videos: rows.slice(0, limit), more: rows.length > limit };
}

export type VideoFilter = 'all' | 'allowed' | 'banned';

/** A channel's videos for grown-ups, including banned ones and which banned playlists hide them. */
export async function parentChannelVideos(
	db: DB,
	channelId: string,
	limit: number,
	opts: { query?: string; show?: VideoFilter } = {}
) {
	const patterns = searchPatterns(opts.query ?? '');
	const show = opts.show ?? 'all';
	const filterClause =
		show === 'allowed'
			? notBannedVideo
			: show === 'banned'
				? sql`NOT ${notBannedVideo}`
				: undefined;

	const [[counts], rows] = await Promise.all([
		db
			.select({
				all: sql<number>`COUNT(*)`.mapWith(Number),
				allowed:
					sql<number>`COALESCE(SUM(CASE WHEN ${notBannedVideo} THEN 1 ELSE 0 END), 0)`.mapWith(
						Number
					),
				banned:
					sql<number>`COALESCE(SUM(CASE WHEN NOT ${notBannedVideo} THEN 1 ELSE 0 END), 0)`.mapWith(
						Number
					)
			})
			.from(video)
			.where(eq(video.channelId, channelId)),
		db
			.select({
				id: video.id,
				title: video.title,
				publishedAt: video.publishedAt,
				seconds: video.seconds,
				bannedAt: video.bannedAt
			})
			.from(video)
			.where(
				and(
					eq(video.channelId, channelId),
					filterClause,
					...patterns.map((p) => sql`${video.title} LIKE ${p} ESCAPE '\\'`)
				)
			)
			.orderBy(desc(video.publishedAt))
			.limit(limit + 1)
	]);

	const page = rows.slice(0, limit);
	const byVideo = new Map<string, string[]>();
	for (const batch of chunk(
		page.map((r) => r.id),
		IDS_PER_UPDATE
	)) {
		const hits = await db
			.select({ videoId: playlistVideo.videoId, title: playlist.title })
			.from(playlistVideo)
			.innerJoin(playlist, eq(playlist.id, playlistVideo.playlistId))
			.where(and(inArray(playlistVideo.videoId, batch), isNotNull(playlist.bannedAt)))
			.orderBy(asc(playlist.sortOrder));
		for (const h of hits) {
			const list = byVideo.get(h.videoId);
			if (list) list.push(h.title);
			else byVideo.set(h.videoId, [h.title]);
		}
	}

	return {
		videos: page.map((v) => ({ ...v, bannedPlaylists: byVideo.get(v.id) ?? [] })),
		more: rows.length > limit,
		counts: counts ?? { all: 0, allowed: 0, banned: 0 }
	};
}

/** Searches allowed channels (with unbanned videos) and their unbanned videos locally in D1. */
export async function searchAll(db: DB, query: string, limit: number) {
	const patterns = searchPatterns(query);
	if (!patterns.length) return { channels: [], videos: [], more: false };

	const [channels, rows] = await Promise.all([
		kidsChannels(db, query),
		db
			.select({
				id: video.id,
				title: video.title,
				publishedAt: video.publishedAt,
				seconds: video.seconds,
				channelTitle: channel.title
			})
			.from(video)
			.innerJoin(channel, eq(video.channelId, channel.id))
			.where(
				and(
					notBannedVideo,
					...patterns.map(
						(p) =>
							sql`(${video.title} LIKE ${p} ESCAPE '\\' OR ${channel.title} LIKE ${p} ESCAPE '\\')`
					)
				)
			)
			.orderBy(desc(video.publishedAt))
			.limit(limit + 1)
	]);

	return { channels, videos: rows.slice(0, limit), more: rows.length > limit };
}

/** A video, if it's on an allowed channel and not banned (the only ones the player will play). */
export async function getVideo(db: DB, id: string) {
	const [v] = await db
		.select({
			id: video.id,
			title: video.title,
			publishedAt: video.publishedAt,
			seconds: video.seconds,
			channelId: channel.id,
			channelTitle: channel.title,
			avatar: channel.avatar
		})
		.from(video)
		.innerJoin(channel, eq(video.channelId, channel.id))
		.where(and(eq(video.id, id), notBannedVideo));
	return v ?? null;
}

/** Which of these video ids are allowed and not banned (used to prune Continue watching). */
export async function allowedVideoIds(db: DB, ids: string[]) {
	const unique = [...new Set(ids.filter(Boolean))].slice(0, 30);
	if (!unique.length) return [];
	const rows = await db
		.select({ id: video.id })
		.from(video)
		.innerJoin(channel, eq(video.channelId, channel.id))
		.where(and(inArray(video.id, unique), notBannedVideo));
	return rows.map((r) => r.id);
}

/** Bans or unbans a single video on the given channel. Returns true if a row matched. */
export async function setVideoBanned(
	db: DB,
	channelId: string,
	videoId: string,
	banned: boolean,
	now = new Date()
) {
	const updated = await db
		.update(video)
		.set({ bannedAt: banned ? now.toISOString() : null })
		.where(and(eq(video.id, videoId), eq(video.channelId, channelId)))
		.returning({ id: video.id });
	return updated.length > 0;
}

async function saveVideos(db: DB, channelId: string, videos: VideoInfo[]) {
	const rows = videos.map((v) => ({ ...v, channelId }));
	const inserts = [];
	for (let i = 0; i < rows.length; i += ROWS_PER_INSERT) {
		inserts.push(
			db
				.insert(video)
				.values(rows.slice(i, i + ROWS_PER_INSERT))
				.onConflictDoUpdate({
					target: video.id,
					set: { title: sql`excluded.title`, seconds: sql`excluded.seconds` },
					setWhere: sql`${video.title} != excluded.title OR ${video.seconds} != excluded.seconds`
				})
		);
	}
	const [first, ...rest] = inserts;
	if (first !== undefined) await db.batch([first, ...rest]);
}

/** Adds a channel with its newest videos; older ones follow in later syncs. */
export async function addChannel(db: DB, yt: YouTube, info: ChannelInfo, now = new Date()) {
	const page = await yt.uploads(info.id);
	await db
		.insert(channel)
		.values({
			...info,
			addedAt: now.toISOString(),
			checkedAt: now.toISOString(),
			olderPage: page.next
		})
		.onConflictDoUpdate({
			target: channel.id,
			set: { title: info.title, handle: info.handle, avatar: info.avatar }
		});
	await saveVideos(db, info.id, page.videos);
}

export async function removeChannel(db: DB, id: string) {
	// Its videos and playlists go too (on delete cascade), but D1 needs foreign keys spelled out.
	await db.batch([
		db
			.delete(playlistVideo)
			.where(
				sql`${playlistVideo.playlistId} IN (SELECT ${playlist.id} FROM ${playlist} WHERE ${playlist.channelId} = ${id})`
			),
		db.delete(playlist).where(eq(playlist.channelId, id)),
		db.delete(video).where(eq(video.channelId, id)),
		db.delete(channel).where(eq(channel.id, id))
	]);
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

/**
 * Keeps the videos up to date, a few pages at a time (visits start it, at most
 * every 10 minutes): first the newest videos of channels not checked for a while, then
 * older videos of channels still being fetched, back to their first.
 */
export async function sync(db: DB, yt: YouTube, now = new Date()) {
	let pages = 0;
	const done: string[] = [];
	const failedIds: string[] = [];
	const stale = new Date(now.getTime() - REFRESH_HOURS * 3_600_000).toISOString();

	const due = await db
		.select({ id: channel.id, title: channel.title })
		.from(channel)
		.where(sql`${channel.checkedAt} IS NULL OR ${channel.checkedAt} < ${stale}`)
		.orderBy(asc(channel.checkedAt))
		.limit(PAGES_PER_SYNC);
	for (const c of due) {
		try {
			const page = await yt.uploads(c.id);
			await saveVideos(db, c.id, page.videos);
			await db.update(channel).set({ checkedAt: now.toISOString() }).where(eq(channel.id, c.id));
			done.push(`${c.title}: newest`);
		} catch (e) {
			console.error(`Channel sync failed for ${c.id}`, e);
			failedIds.push(c.id);
			await db
				.update(channel)
				.set({ checkedAt: now.toISOString() })
				.where(eq(channel.id, c.id))
				.catch((err) => console.error(`Failed to advance checkedAt for ${c.id}`, err));
		}
		pages++;
	}

	while (pages < PAGES_PER_SYNC) {
		const [c] = await db
			.select({ id: channel.id, title: channel.title, olderPage: channel.olderPage })
			.from(channel)
			.where(
				failedIds.length
					? and(isNotNull(channel.olderPage), notInArray(channel.id, failedIds))
					: isNotNull(channel.olderPage)
			)
			.orderBy(asc(channel.addedAt))
			.limit(1);
		if (!c) break;
		try {
			const page = await yt.uploads(c.id, c.olderPage);
			await saveVideos(db, c.id, page.videos);
			await db.update(channel).set({ olderPage: page.next }).where(eq(channel.id, c.id));
			done.push(`${c.title}: older`);
		} catch (e) {
			console.error(`Channel backfill failed for ${c.id}`, e);
			failedIds.push(c.id);
		}
		pages++;
	}
	return done;
}

/** Which of these channels are already on the list. */
export async function knownChannels(db: DB, ids: string[]) {
	if (!ids.length) return new Set<string>();
	const rows = await db.select({ id: channel.id }).from(channel).where(inArray(channel.id, ids));
	return new Set(rows.map((r) => r.id));
}

/**
 * Syncs if no sync has started in the last 10 minutes. Called on visits (the free
 * plan's five cron triggers are taken by other apps). Claiming the slot is one
 * query, so two visits at once can't both sync.
 */
export async function syncIfDue(db: DB, yt: YouTube, now = new Date()) {
	const cutoff = new Date(now.getTime() - SYNC_EVERY_MINUTES * 60_000).toISOString();
	const claimed = await db
		.insert(syncState)
		.values({ id: 1, startedAt: now.toISOString() })
		.onConflictDoUpdate({
			target: syncState.id,
			set: { startedAt: now.toISOString() },
			setWhere: lt(syncState.startedAt, cutoff)
		})
		.returning({ id: syncState.id });
	return claimed.length ? sync(db, yt, now) : null;
}
