import { and, asc, count, desc, eq, inArray, isNotNull, lt, notInArray, sql } from 'drizzle-orm';
import type { DB } from './db/index.ts';
import { channel, playlist, playlistVideo, syncState, video } from './db/schema.ts';
import type { ChannelInfo, VideoInfo, YouTube } from './youtube.ts';

/** Visits start a sync at most this often. */
const SYNC_EVERY_MINUTES = 10;
/** How often a channel's newest videos are fetched again. */
const REFRESH_HOURS = 6;
/** Pages of 50 videos per sync: each is two YouTube calls and a few D1 queries. */
const PAGES_PER_SYNC = 5;
/** D1 allows 100 bound values per query; a video row has 5. */
const ROWS_PER_INSERT = 20;
/** A playlist upsert has 6 bound values; a playlist_video row has 3. */
const ROWS_PER_PLAYLIST_UPSERT = 15;
const ROWS_PER_PLAYLIST_VIDEO = 30;
/** Max pages of 50 items fetched when syncing a playlist (200 items, 4 API units). */
const MAX_PLAYLIST_PAGES = 4;
/** Cap search tokens so queries stay well under D1's bound-value limit. */
const MAX_SEARCH_WORDS = 6;
const MAX_SEARCH_LENGTH = 100;

function isStale(checkedAt: string | null, now: Date) {
	if (!checkedAt) return true;
	const cutoff = new Date(now.getTime() - REFRESH_HOURS * 3_600_000).toISOString();
	return checkedAt < cutoff;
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

/** The channels the kids see, A to Z: those with videos so far (optionally filtered by title). */
export function kidsChannels(db: DB, query = '') {
	const patterns = searchPatterns(query);
	return db
		.select({ id: channel.id, title: channel.title, avatar: channel.avatar })
		.from(channel)
		.where(
			and(
				sql`EXISTS (SELECT 1 FROM ${video} WHERE ${video.channelId} = ${channel.id})`,
				...patterns.map((p) => sql`${channel.title} LIKE ${p} ESCAPE '\\'`)
			)
		)
		.orderBy(sql`${channel.title} COLLATE NOCASE`);
}

/** Every channel, A to Z, with how many videos it has (for the grown-ups' page). */
export function listChannels(db: DB) {
	return db
		.select({
			id: channel.id,
			title: channel.title,
			handle: channel.handle,
			avatar: channel.avatar,
			fetchingOlder: sql<boolean>`${channel.olderPage} IS NOT NULL`.mapWith(Boolean),
			videos: count(video.id)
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

/** A channel's newest `limit` videos (optionally filtered by title), and whether there are more. */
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
				...patterns.map((p) => sql`${video.title} LIKE ${p} ESCAPE '\\'`)
			)
		)
		.orderBy(desc(video.publishedAt))
		.limit(limit + 1);
	return { videos: rows.slice(0, limit), more: rows.length > limit };
}

/** Searches allowed channels (with videos) and their videos locally in D1. */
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

/** A video, if it's on an allowed channel (the only ones the player will play). */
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
		.where(eq(video.id, id));
	return v ?? null;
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
					set: { title: sql`excluded.title`, seconds: sql`excluded.seconds` }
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
	c: { id: string; playlistsCheckedAt: string | null },
	now = new Date()
) {
	if (!isStale(c.playlistsCheckedAt, now)) return;
	try {
		const items = await yt.playlists(c.id);
		const ids = items.map((p) => p.id);
		const stale = ids.length
			? and(eq(playlist.channelId, c.id), notInArray(playlist.id, ids))
			: eq(playlist.channelId, c.id);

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
						}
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
			db.update(channel).set({ playlistsCheckedAt: now.toISOString() }).where(eq(channel.id, c.id))
		]);
	} catch (e) {
		console.error('Playlist list sync failed', e);
	}
}

/** A channel's playlists (optionally filtered by title), hiding checked playlists with no playable videos. */
export async function channelPlaylists(db: DB, channelId: string, query = '') {
	const patterns = searchPatterns(query);
	const playableCount = sql<number>`(
		SELECT COUNT(*)
		FROM ${playlistVideo} pv
		INNER JOIN ${video} v ON v.id = pv.video_id
		INNER JOIN ${channel} c ON c.id = v.channel_id
		WHERE pv.playlist_id = "playlist"."id"
	)`;
	const firstVideoId = sql<string | null>`(
		SELECT pv.video_id
		FROM ${playlistVideo} pv
		INNER JOIN ${video} v ON v.id = pv.video_id
		INNER JOIN ${channel} c ON c.id = v.channel_id
		WHERE pv.playlist_id = "playlist"."id"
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

/** A channel's playlist, only if the channel is on the allowlist. */
export async function getPlaylist(db: DB, channelId: string, playlistId: string) {
	const [p] = await db
		.select({
			id: playlist.id,
			title: playlist.title,
			checkedAt: playlist.checkedAt,
			channelId: channel.id,
			channelTitle: channel.title,
			avatar: channel.avatar,
			fetchingOlder: sql<boolean>`${channel.olderPage} IS NOT NULL`.mapWith(Boolean)
		})
		.from(playlist)
		.innerJoin(channel, eq(playlist.channelId, channel.id))
		.where(and(eq(playlist.id, playlistId), eq(playlist.channelId, channelId)));
	return p ?? null;
}

/** An allowed channel's playlist containing `videoId`, for returning from the player. */
export async function getVideoPlaylist(db: DB, videoId: string, playlistId: string) {
	const [p] = await db
		.select({ id: playlist.id, title: playlist.title, channelId: channel.id })
		.from(playlist)
		.innerJoin(channel, eq(playlist.channelId, channel.id))
		.innerJoin(
			playlistVideo,
			and(eq(playlistVideo.playlistId, playlist.id), eq(playlistVideo.videoId, videoId))
		)
		.where(eq(playlist.id, playlistId));
	return p ?? null;
}

/** Refreshes a playlist's items (up to 200) if never checked or stale (6h); keeps cached items on API error. */
export async function ensurePlaylistItems(
	db: DB,
	yt: YouTube,
	p: { id: string; checkedAt: string | null },
	now = new Date()
) {
	if (!isStale(p.checkedAt, now)) return;
	try {
		const seen = new Set<string>();
		let page: string | null = null;
		for (let i = 0; i < MAX_PLAYLIST_PAGES; i++) {
			const res = await yt.playlistItems(p.id, page);
			for (const id of res.videoIds) seen.add(id);
			if (!res.next) break;
			page = res.next;
		}

		const rows = [...seen].map((videoId, position) => ({ playlistId: p.id, videoId, position }));
		const inserts = [];
		for (let i = 0; i < rows.length; i += ROWS_PER_PLAYLIST_VIDEO) {
			inserts.push(db.insert(playlistVideo).values(rows.slice(i, i + ROWS_PER_PLAYLIST_VIDEO)));
		}

		await db.batch([
			db.delete(playlistVideo).where(eq(playlistVideo.playlistId, p.id)),
			...inserts,
			db.update(playlist).set({ checkedAt: now.toISOString() }).where(eq(playlist.id, p.id))
		]);
	} catch (e) {
		console.error('Playlist items sync failed', e);
	}
}

/** Playable videos in a playlist (only allowed non-Shorts in `video`), in playlist order. */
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
		.innerJoin(video, eq(playlistVideo.videoId, video.id))
		.innerJoin(channel, eq(video.channelId, channel.id))
		.where(
			and(
				eq(playlistVideo.playlistId, playlistId),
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
	const stale = new Date(now.getTime() - REFRESH_HOURS * 3_600_000).toISOString();

	const due = await db
		.select({ id: channel.id, title: channel.title })
		.from(channel)
		.where(sql`${channel.checkedAt} IS NULL OR ${channel.checkedAt} < ${stale}`)
		.orderBy(asc(channel.checkedAt))
		.limit(PAGES_PER_SYNC);
	for (const c of due) {
		const page = await yt.uploads(c.id);
		await saveVideos(db, c.id, page.videos);
		await db.update(channel).set({ checkedAt: now.toISOString() }).where(eq(channel.id, c.id));
		done.push(`${c.title}: newest`);
		pages++;
	}

	while (pages < PAGES_PER_SYNC) {
		const [c] = await db
			.select({ id: channel.id, title: channel.title, olderPage: channel.olderPage })
			.from(channel)
			.where(isNotNull(channel.olderPage))
			.orderBy(asc(channel.addedAt))
			.limit(1);
		if (!c) break;
		const page = await yt.uploads(c.id, c.olderPage);
		await saveVideos(db, c.id, page.videos);
		await db.update(channel).set({ olderPage: page.next }).where(eq(channel.id, c.id));
		done.push(`${c.title}: older`);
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
