CREATE TABLE `tube_channel` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`handle` text,
	`avatar` text,
	`added_at` text NOT NULL,
	`checked_at` text,
	`older_page` text,
	`playlists_checked_at` text,
	`playlists_attempted_at` text
);
--> statement-breakpoint
CREATE TABLE `tube_playlist` (
	`id` text PRIMARY KEY NOT NULL,
	`channel_id` text NOT NULL,
	`title` text NOT NULL,
	`thumb` text,
	`item_count` integer NOT NULL,
	`sort_order` integer NOT NULL,
	`checked_at` text,
	`attempted_at` text,
	`banned_at` text,
	FOREIGN KEY (`channel_id`) REFERENCES `tube_channel`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `tube_playlist_channel_idx` ON `tube_playlist` (`channel_id`,`sort_order`);--> statement-breakpoint
CREATE TABLE `tube_playlist_video` (
	`playlist_id` text NOT NULL,
	`video_id` text NOT NULL,
	`position` integer NOT NULL,
	PRIMARY KEY(`playlist_id`, `video_id`),
	FOREIGN KEY (`playlist_id`) REFERENCES `tube_playlist`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `tube_playlist_video_order_idx` ON `tube_playlist_video` (`playlist_id`,`position`);--> statement-breakpoint
CREATE INDEX `tube_playlist_video_video_idx` ON `tube_playlist_video` (`video_id`);--> statement-breakpoint
CREATE TABLE `tube_session` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` integer NOT NULL,
	`expires_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `tube_user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `tube_session_user_idx` ON `tube_session` (`user_id`);--> statement-breakpoint
CREATE TABLE `tube_sync_state` (
	`id` integer PRIMARY KEY NOT NULL,
	`started_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `tube_user` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`email` text NOT NULL,
	`name` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tube_user_email_unique` ON `tube_user` (`email`);--> statement-breakpoint
CREATE TABLE `tube_video` (
	`id` text PRIMARY KEY NOT NULL,
	`channel_id` text NOT NULL,
	`title` text NOT NULL,
	`published_at` text NOT NULL,
	`seconds` integer NOT NULL,
	`banned_at` text,
	FOREIGN KEY (`channel_id`) REFERENCES `tube_channel`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `tube_video_channel_idx` ON `tube_video` (`channel_id`,`published_at`);