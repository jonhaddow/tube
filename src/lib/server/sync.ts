import { and, asc, eq, isNotNull, lt, notInArray, sql } from 'drizzle-orm';
import type { DB } from './db/index.ts';
import { channel, syncState, video } from './db/schema.ts';
import { REFRESH_HOURS } from './query.ts';
import type { VideoInfo, YouTube } from './youtube.ts';

/** Visits start a sync at most this often. */
const SYNC_EVERY_MINUTES = 10;
/** Pages of 50 videos per sync: each is two YouTube calls and a few D1 queries. */
const PAGES_PER_SYNC = 5;
/** D1 allows 100 bound values per query; a video row has 5. */
const ROWS_PER_INSERT = 20;

export async function saveVideos(db: DB, channelId: string, videos: VideoInfo[]) {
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
