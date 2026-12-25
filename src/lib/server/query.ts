import { sql } from 'drizzle-orm';
import { playlist, playlistVideo, video } from './db/schema.ts';

/** How often a channel's newest videos or cached playlists are fetched again. */
export const REFRESH_HOURS = 6;
/** Max ids per IN (...) clause to stay under D1's 100 bound values limit. */
export const IDS_PER_UPDATE = 90;
/** Cap search tokens so queries stay well under D1's bound-value limit. */
const MAX_SEARCH_WORDS = 6;
const MAX_SEARCH_LENGTH = 100;

/** True when a video isn't banned directly or via any banned playlist. */
export const notBannedVideo = sql`(${video.bannedAt} IS NULL AND NOT EXISTS (
	SELECT 1 FROM ${playlistVideo} bpv
	INNER JOIN ${playlist} bp ON bp.id = bpv.playlist_id
	WHERE bpv.video_id = ${video.id} AND bp.banned_at IS NOT NULL
))`;

export function chunk<T>(items: T[], size: number): T[][] {
	const out: T[][] = [];
	for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
	return out;
}

/** Splits a query into escaped SQL LIKE patterns (all words must match). */
export function searchPatterns(query: string): string[] {
	return query
		.trim()
		.slice(0, MAX_SEARCH_LENGTH)
		.split(/\s+/)
		.filter(Boolean)
		.slice(0, MAX_SEARCH_WORDS)
		.map((w) => `%${w.replace(/[\\%_]/g, '\\$&')}%`);
}
