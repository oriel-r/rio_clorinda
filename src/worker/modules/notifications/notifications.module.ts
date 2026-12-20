import type { Database } from "../../platform/cloudflare/db";
import type { Logger } from "../../platform/cloudflare/logger";
import {
	createWebPushSender,
	type VapidConfig,
	type WebPushSender,
} from "../../platform/cloudflare/web-push";
import type { PushQueueSender } from "./notifications.queue";
import { createNotificationsRepository } from "./notifications.repository";
import {
	createNotificationsService,
	type NotificationsService,
} from "./notifications.service";

export interface NotificationsModuleOptions {
	db: Database;
	vapid: VapidConfig | null;
	queue?: PushQueueSender | null;
	sender?: WebPushSender | null;
	fetchFn?: typeof fetch;
	now?: () => Date;
	logger?: Logger;
}

export function createNotificationsModule(
	options: NotificationsModuleOptions,
): NotificationsService {
	const repository = createNotificationsRepository(options.db);
	const sender =
		options.sender !== undefined
			? options.sender
			: options.vapid
				? createWebPushSender({
						vapid: options.vapid,
						fetchFn: options.fetchFn,
						now: options.now ? () => options.now!().getTime() : undefined,
					})
				: null;

	return createNotificationsService({
		repository,
		vapid: options.vapid,
		sender,
		queue: options.queue ?? null,
		now: options.now,
		logger: options.logger,
	});
}

export type NotificationsModule = NotificationsService;
