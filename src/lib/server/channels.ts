import { and, asc, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import type { DB } from './db/index.ts';
import { channel, playlist, playlistVideo, video } from './db/schema.ts';
import { IDS_PER_UPDATE, chunk, notBannedVideo, searchPatterns } from './query.ts';
import { saveVideos } from './sync.ts';
import type { ChannelInfo, YouTube } from './youtube.ts';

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

/** Which of these channels are already on the list. */
export async function knownChannels(db: DB, ids: string[]) {
	if (!ids.length) return new Set<string>();
	const rows = await db.select({ id: channel.id }).from(channel).where(inArray(channel.id, ids));
	return new Set(rows.map((r) => r.id));
}
