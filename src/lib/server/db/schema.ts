import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

// Times are ISO timestamps.

/** People who can sign in (Google accounts): the grown-ups who choose the channels. */
export const user = sqliteTable('tube_user', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	email: text('email').notNull().unique(),
	name: text('name').notNull()
});

export type User = typeof user.$inferSelect;

/** Signed-in sessions. The id is the SHA-256 of the cookie's token, never the token itself. */
export const session = sqliteTable(
	'tube_session',
	{
		id: text('id').primaryKey(),
		userId: integer('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		expiresAt: text('expires_at').notNull()
	},
	(t) => [index('tube_session_user_idx').on(t.userId)]
);

/** A YouTube channel on the allowlist: the only videos the kids can see. */
export const channel = sqliteTable('tube_channel', {
	/** YouTube's channel id (UC…). */
	id: text('id').primaryKey(),
	title: text('title').notNull(),
	/** @handle, if it has one. */
	handle: text('handle'),
	avatar: text('avatar'),
	addedAt: text('added_at').notNull(),
	/** When its newest videos were last fetched (the sync refreshes the stalest first). */
	checkedAt: text('checked_at'),
	/**
	 * Where fetching its older videos got to (YouTube's page token), working back
	 * through the whole channel a few pages per sync. Null once it's reached the start.
	 */
	olderPage: text('older_page'),
	/** When its playlist list was last fetched (null until first check). */
	playlistsCheckedAt: text('playlists_checked_at'),
	/** When its playlist list fetch last failed (short cooldown before retrying). */
	playlistsAttemptedAt: text('playlists_attempted_at')
});

export type Channel = typeof channel.$inferSelect;

/** A channel's video (no Shorts, live streams or videos that can't be embedded). */
export const video = sqliteTable(
	'tube_video',
	{
		id: text('id').primaryKey(),
		channelId: text('channel_id')
			.notNull()
			.references(() => channel.id, { onDelete: 'cascade' }),
		title: text('title').notNull(),
		publishedAt: text('published_at').notNull(),
		/** Length in seconds. */
		seconds: integer('seconds').notNull(),
		/** When a grown-up banned this video (null when allowed). */
		bannedAt: text('banned_at')
	},
	(t) => [index('tube_video_channel_idx').on(t.channelId, t.publishedAt)]
);

export type Video = typeof video.$inferSelect;

/** A channel's YouTube playlist. */
export const playlist = sqliteTable(
	'tube_playlist',
	{
		/** YouTube's playlist id (PL…). */
		id: text('id').primaryKey(),
		channelId: text('channel_id')
			.notNull()
			.references(() => channel.id, { onDelete: 'cascade' }),
		title: text('title').notNull(),
		/** Preview thumbnail URL (i.ytimg.com/vi/… only), used before items are synced. */
		thumb: text('thumb'),
		/** Item count reported by YouTube (approximate until items are synced). */
		itemCount: integer('item_count').notNull(),
		/** Order as returned by YouTube. */
		sortOrder: integer('sort_order').notNull(),
		/** When its items were last fetched (null until opened or synced). */
		checkedAt: text('checked_at'),
		/** When its items fetch last failed (short cooldown before retrying). */
		attemptedAt: text('attempted_at'),
		/** When a grown-up banned this playlist and its videos (null when allowed). */
		bannedAt: text('banned_at')
	},
	(t) => [index('tube_playlist_channel_idx').on(t.channelId, t.sortOrder)]
);

export type Playlist = typeof playlist.$inferSelect;

/** Video ids in a playlist, in order. Joined with `video` on read so only allowed non-Shorts play. */
export const playlistVideo = sqliteTable(
	'tube_playlist_video',
	{
		playlistId: text('playlist_id')
			.notNull()
			.references(() => playlist.id, { onDelete: 'cascade' }),
		videoId: text('video_id').notNull(),
		position: integer('position').notNull()
	},
	(t) => [
		primaryKey({ columns: [t.playlistId, t.videoId] }),
		index('tube_playlist_video_order_idx').on(t.playlistId, t.position),
		index('tube_playlist_video_video_idx').on(t.videoId)
	]
);

/** One row: when a sync last started, so visits start one at most every 10 minutes. */
export const syncState = sqliteTable('tube_sync_state', {
	id: integer('id').primaryKey(),
	startedAt: text('started_at').notNull()
});
