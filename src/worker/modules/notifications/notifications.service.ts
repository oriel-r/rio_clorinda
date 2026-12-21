import type { HydrometrySnapshotResponse } from "../../../shared/hydrometry";
import type { CreatableMarkerType } from "../../../shared/markers";
import {
	formatHydrometryNotification,
	formatMarkerFollowUpNotification,
	HYDROMETRY_DISPATCH_STATE_KEY,
	isWithinMarkerFollowUpHours,
	type PushConfigResponse,
	type PushSubscriptionResponse,
	selectNotificationHeroStation,
	shouldDispatchRiverNotification,
	type UpsertPushSubscriptionBody,
} from "../../../shared/notifications";
import { createLogger, type Logger } from "../../platform/cloudflare/logger";
import type { VapidConfig, WebPushSender } from "../../platform/cloudflare/web-push";
import {
	PUSH_BATCH_MESSAGE_KIND,
	PUSH_MAX_PARTIAL_RETRIES,
	PUSH_MAX_SEND_BATCH_MESSAGES,
	PUSH_SUBSCRIPTION_BATCH_SIZE,
	type PushBatchQueueMessage,
	type PushQueueSender,
} from "./notifications.queue";
import type { NotificationsRepository } from "./notifications.repository";

const MAX_USER_AGENT_LENGTH = 512;

export class PushNotConfiguredError extends Error {
	constructor() {
		super("Web Push notifications are not configured on this server.");
		this.name = "PushNotConfiguredError";
	}
}

export interface NotificationsServiceOptions {
	repository: NotificationsRepository;
	vapid: VapidConfig | null;
	sender: WebPushSender | null;
	queue: PushQueueSender | null;
	now?: () => Date;
	logger?: Logger;
}

export interface DispatchHydrometryResult {
	dispatched: boolean;
	reason?:
		| "no_reading"
		| "suppressed"
		| "already_claimed"
		| "push_disabled"
		| "no_subscriptions";
	stationId?: string;
	observedAt?: string;
	enqueuedBatches?: number;
	enqueuedSubscriptions?: number;
}

export interface ProcessPushBatchResult {
	outcome: "acked" | "partial_requeued" | "retry_all";
	sent: number;
	gone: number;
	failed: number;
	retryable: number;
	purged: number;
}

export interface SubscriptionContext {
	actorSessionHash: string | null;
	userAgent: string | null;
}

export interface MarkerFollowUpCandidate {
	id: string;
	type: CreatableMarkerType;
	description: string | null;
	createdBySessionHash: string;
	followUpCount: number;
}

export interface DispatchMarkerFollowUpsResult {
	dispatchedMarkers: number;
	enqueuedBatches: number;
	enqueuedSubscriptions: number;
	skippedReason?: "push_disabled" | "quiet_hours" | "no_candidates";
}

export function createNotificationsService(
	options: NotificationsServiceOptions,
) {
	const { repository, vapid, sender, queue } = options;
	const nowFn = options.now ?? (() => new Date());
	const logger = options.logger ?? createLogger(["notifications", "service"]);

	const isPushConfigured = (): boolean =>
		vapid !== null && sender !== null && queue !== null;

	return {
		getPublicConfig(): PushConfigResponse {
			const enabled = isPushConfigured();
			return {
				enabled,
				vapidPublicKey: enabled && vapid ? vapid.publicKey : null,
			};
		},

		async upsertSubscription(
			body: UpsertPushSubscriptionBody,
			context: SubscriptionContext,
		): Promise<PushSubscriptionResponse> {
			if (!isPushConfigured()) {
				throw new PushNotConfiguredError();
			}
			const nowIso = nowFn().toISOString();
			const expirationTime =
				typeof body.expirationTime === "number" &&
				Number.isFinite(body.expirationTime)
					? new Date(body.expirationTime).toISOString()
					: null;
			const userAgent = context.userAgent
				? context.userAgent.slice(0, MAX_USER_AGENT_LENGTH)
				: null;

			const row = await repository.upsertSubscription({
				id: crypto.randomUUID(),
				endpoint: body.endpoint,
				p256dh: body.keys.p256dh,
				auth: body.keys.auth,
				expirationTime,
				actorSessionHash: context.actorSessionHash,
				userAgent,
				markerFollowUpsEnabled: body.markerFollowUpsEnabled,
				nowIso,
			});

			return {
				subscribed: true,
				updatedAt: row.updatedAt,
			};
		},

		async removeSubscription(endpoint: string): Promise<void> {
			await repository.deleteByEndpoint(endpoint);
		},

		async dispatchHydrometrySnapshot(
			snapshot: HydrometrySnapshotResponse,
		): Promise<DispatchHydrometryResult> {
			const selected = selectNotificationHeroStation(snapshot.stations);
			if (!selected) {
				return { dispatched: false, reason: "no_reading" };
			}

			const nowDate = nowFn();
			const nowMs = nowDate.getTime();
			const nowIso = nowDate.toISOString();

			const previousRow = await repository.getDispatchState(
				HYDROMETRY_DISPATCH_STATE_KEY,
			);
			const previousState = previousRow
				? {
						stationId: previousRow.stationId,
						observedAt: previousRow.observedAt,
						floodStatus: previousRow.floodStatus,
						dispatchedAt: previousRow.dispatchedAt,
					}
				: null;

			if (
				!shouldDispatchRiverNotification({
					stationId: selected.stationId,
					isFallback: selected.isFallback,
					reading: selected.reading,
					previousState,
					nowMs,
				})
			) {
				return {
					dispatched: false,
					reason: "suppressed",
					stationId: selected.stationId,
					observedAt: selected.reading.observedAt,
				};
			}

			if (!isPushConfigured() || !queue) {
				return {
					dispatched: false,
					reason: "push_disabled",
					stationId: selected.stationId,
					observedAt: selected.reading.observedAt,
				};
			}

			const claimed = await repository.claimDispatchState({
				key: HYDROMETRY_DISPATCH_STATE_KEY,
				stationId: selected.stationId,
				observedAt: selected.reading.observedAt,
				floodStatus: selected.reading.floodStatus,
				dispatchedAt: nowIso,
				updatedAt: nowIso,
			});
			if (!claimed) {
				return {
					dispatched: false,
					reason: "already_claimed",
					stationId: selected.stationId,
					observedAt: selected.reading.observedAt,
				};
			}

			const payload = formatHydrometryNotification({
				stationId: selected.stationId,
				isFallback: selected.isFallback,
				reading: selected.reading,
			});

			let afterId: string | null = null;
			let enqueuedBatches = 0;
			let enqueuedSubscriptions = 0;
			let pendingMessages: Array<{ body: PushBatchQueueMessage }> = [];

			const flushMessages = async () => {
				if (pendingMessages.length === 0) {
					return;
				}
				await queue.sendBatch(pendingMessages);
				enqueuedBatches += pendingMessages.length;
				pendingMessages = [];
			};

			while (true) {
				const ids = await repository.listSubscriptionIdsBatch(
					afterId,
					PUSH_SUBSCRIPTION_BATCH_SIZE,
				);
				if (ids.length === 0) {
					break;
				}
				afterId = ids[ids.length - 1];
				enqueuedSubscriptions += ids.length;
				pendingMessages.push({
					body: {
						kind: PUSH_BATCH_MESSAGE_KIND,
						subscriptionIds: ids,
						payload,
						attempt: 0,
					},
				});
				if (pendingMessages.length >= PUSH_MAX_SEND_BATCH_MESSAGES) {
					await flushMessages();
				}
			}

			await flushMessages();

			if (enqueuedSubscriptions === 0) {
				return {
					dispatched: false,
					reason: "no_subscriptions",
					stationId: selected.stationId,
					observedAt: selected.reading.observedAt,
					enqueuedBatches: 0,
					enqueuedSubscriptions: 0,
				};
			}

			logger.info("Enqueued hydrometry push notification batches", {
				stationId: selected.stationId,
				observedAt: selected.reading.observedAt,
				isFallback: selected.isFallback,
				floodStatus: selected.reading.floodStatus,
				enqueuedBatches,
				enqueuedSubscriptions,
			});

			return {
				dispatched: true,
				stationId: selected.stationId,
				observedAt: selected.reading.observedAt,
				enqueuedBatches,
				enqueuedSubscriptions,
			};
		},

		async dispatchMarkerFollowUps(
			candidates: readonly MarkerFollowUpCandidate[],
			claimCandidate: (
				candidate: MarkerFollowUpCandidate,
				nowIso: string,
			) => Promise<boolean>,
		): Promise<DispatchMarkerFollowUpsResult> {
			if (!isPushConfigured() || !queue) {
				return {
					dispatchedMarkers: 0,
					enqueuedBatches: 0,
					enqueuedSubscriptions: 0,
					skippedReason: "push_disabled",
				};
			}

			const nowDate = nowFn();
			if (!isWithinMarkerFollowUpHours(nowDate)) {
				return {
					dispatchedMarkers: 0,
					enqueuedBatches: 0,
					enqueuedSubscriptions: 0,
					skippedReason: "quiet_hours",
				};
			}

			if (candidates.length === 0) {
				return {
					dispatchedMarkers: 0,
					enqueuedBatches: 0,
					enqueuedSubscriptions: 0,
					skippedReason: "no_candidates",
				};
			}

			const uniqueByActor: MarkerFollowUpCandidate[] = [];
			const seenActors = new Set<string>();
			for (const candidate of candidates) {
				if (
					!candidate.createdBySessionHash ||
					seenActors.has(candidate.createdBySessionHash)
				) {
					continue;
				}
				seenActors.add(candidate.createdBySessionHash);
				uniqueByActor.push(candidate);
			}

			if (uniqueByActor.length === 0) {
				return {
					dispatchedMarkers: 0,
					enqueuedBatches: 0,
					enqueuedSubscriptions: 0,
					skippedReason: "no_candidates",
				};
			}

			const subscriptionIdsByActor =
				await repository.listFollowUpSubscriptionIdsBySessionHashes(
					uniqueByActor.map((candidate) => candidate.createdBySessionHash),
				);

			const nowIso = nowDate.toISOString();
			let dispatchedMarkers = 0;
			let enqueuedBatches = 0;
			let enqueuedSubscriptions = 0;
			let pendingMessages: Array<{ body: PushBatchQueueMessage }> = [];

			const flushMessages = async () => {
				if (pendingMessages.length === 0) {
					return;
				}
				await queue.sendBatch(pendingMessages);
				enqueuedBatches += pendingMessages.length;
				pendingMessages = [];
			};

			for (const candidate of uniqueByActor) {
				const subscriptionIds = subscriptionIdsByActor.get(
					candidate.createdBySessionHash,
				);
				if (!subscriptionIds || subscriptionIds.length === 0) {
					continue;
				}
				const claimed = await claimCandidate(candidate, nowIso);
				if (!claimed) {
					continue;
				}
				dispatchedMarkers += 1;
				const payload = formatMarkerFollowUpNotification({
					markerId: candidate.id,
					markerType: candidate.type,
					description: candidate.description,
					followUpNumber: candidate.followUpCount + 1,
				});
				for (
					let offset = 0;
					offset < subscriptionIds.length;
					offset += PUSH_SUBSCRIPTION_BATCH_SIZE
				) {
					const chunk = subscriptionIds.slice(
						offset,
						offset + PUSH_SUBSCRIPTION_BATCH_SIZE,
					);
					enqueuedSubscriptions += chunk.length;
					pendingMessages.push({
						body: {
							kind: PUSH_BATCH_MESSAGE_KIND,
							subscriptionIds: chunk,
							payload,
							attempt: 0,
						},
					});
					if (pendingMessages.length >= PUSH_MAX_SEND_BATCH_MESSAGES) {
						await flushMessages();
					}
				}
			}

			await flushMessages();

			if (dispatchedMarkers > 0) {
				logger.info("Enqueued marker follow-up push notification batches", {
					dispatchedMarkers,
					enqueuedBatches,
					enqueuedSubscriptions,
				});
			}

			return {
				dispatchedMarkers,
				enqueuedBatches,
				enqueuedSubscriptions,
			};
		},

		async processPushBatch(
			message: PushBatchQueueMessage,
		): Promise<ProcessPushBatchResult> {
			if (!sender) {
				logger.warn("Skipping push batch: Web Push sender is not configured", {
					subscriptionCount: message.subscriptionIds.length,
				});
				return {
					outcome: "acked",
					sent: 0,
					gone: 0,
					failed: 0,
					retryable: 0,
					purged: 0,
				};
			}

			const rows = await repository.getSubscriptionsByIds(
				message.subscriptionIds,
			);
			if (rows.length === 0) {
				return {
					outcome: "acked",
					sent: 0,
					gone: 0,
					failed: 0,
					retryable: 0,
					purged: 0,
				};
			}

			const nowIso = nowFn().toISOString();
			const settled = await Promise.allSettled(
				rows.map(async (row) => {
					const result = await sender.send(
						{
							endpoint: row.endpoint,
							p256dh: row.p256dh,
							auth: row.auth,
						},
						message.payload,
					);
					return { id: row.id, result };
				}),
			);

			const sentIds: string[] = [];
			const goneIds: string[] = [];
			const failedIds: string[] = [];
			const retryableIds: string[] = [];

			for (let i = 0; i < settled.length; i += 1) {
				const entry = settled[i];
				if (entry.status === "rejected") {
					retryableIds.push(rows[i].id);
					continue;
				}
				switch (entry.value.result.status) {
					case "sent":
						sentIds.push(entry.value.id);
						break;
					case "gone":
						goneIds.push(entry.value.id);
						break;
					case "retryable":
						retryableIds.push(entry.value.id);
						break;
					case "failed":
						failedIds.push(entry.value.id);
						break;
				}
			}

			const [, deletedGone, purgedFailures] = await Promise.all([
				repository.markSubscriptionsSuccess(sentIds, nowIso),
				repository.deleteByIds(goneIds),
				repository.incrementSubscriptionFailures(failedIds, nowIso),
			]);
			const purged = deletedGone + purgedFailures;

			let outcome: ProcessPushBatchResult["outcome"] = "acked";
			if (retryableIds.length > 0) {
				if (
					sentIds.length === 0 &&
					goneIds.length === 0 &&
					failedIds.length === 0
				) {
					outcome = "retry_all";
				} else if (queue && message.attempt < PUSH_MAX_PARTIAL_RETRIES) {
					await queue.send({
						kind: PUSH_BATCH_MESSAGE_KIND,
						subscriptionIds: retryableIds,
						payload: message.payload,
						attempt: message.attempt + 1,
					});
					outcome = "partial_requeued";
				} else {
					logger.warn(
						"Dropping retryable push deliveries after max partial retries",
						{
							retryableCount: retryableIds.length,
							attempt: message.attempt,
						},
					);
				}
			}

			const targetFields =
				message.payload.type === "hydrometry-reading"
					? {
							payloadType: message.payload.type,
							stationId: message.payload.stationId,
							observedAt: message.payload.observedAt,
						}
					: {
							payloadType: message.payload.type,
							markerId: message.payload.markerId,
							followUpNumber: message.payload.followUpNumber,
						};

			logger.info("Processed push notification batch", {
				...targetFields,
				sent: sentIds.length,
				gone: goneIds.length,
				failed: failedIds.length,
				retryable: retryableIds.length,
				purged,
				outcome,
			});

			return {
				outcome,
				sent: sentIds.length,
				gone: goneIds.length,
				failed: failedIds.length,
				retryable: retryableIds.length,
				purged,
			};
		},
	};
}

export type NotificationsService = ReturnType<typeof createNotificationsService>;
