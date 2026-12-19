ALTER TABLE `playlist` ADD `banned_at` text;--> statement-breakpoint
ALTER TABLE `video` ADD `banned_at` text;--> statement-breakpoint
CREATE INDEX `playlist_video_video_idx` ON `playlist_video` (`video_id`);