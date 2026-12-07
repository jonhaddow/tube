CREATE TABLE `playlist` (
	`id` text PRIMARY KEY NOT NULL,
	`channel_id` text NOT NULL,
	`title` text NOT NULL,
	`thumb` text,
	`item_count` integer NOT NULL,
	`sort_order` integer NOT NULL,
	`checked_at` text,
	FOREIGN KEY (`channel_id`) REFERENCES `channel`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `playlist_channel_idx` ON `playlist` (`channel_id`,`sort_order`);--> statement-breakpoint
CREATE TABLE `playlist_video` (
	`playlist_id` text NOT NULL,
	`video_id` text NOT NULL,
	`position` integer NOT NULL,
	PRIMARY KEY(`playlist_id`, `video_id`),
	FOREIGN KEY (`playlist_id`) REFERENCES `playlist`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `playlist_video_order_idx` ON `playlist_video` (`playlist_id`,`position`);--> statement-breakpoint
ALTER TABLE `channel` ADD `playlists_checked_at` text;