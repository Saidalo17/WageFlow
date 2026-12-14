CREATE TABLE `salary_received` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`month` text NOT NULL,
	`currency` text NOT NULL,
	`net` integer NOT NULL,
	`tax_rate` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `salary_received_user_month` ON `salary_received` (`user_id`,`month`);