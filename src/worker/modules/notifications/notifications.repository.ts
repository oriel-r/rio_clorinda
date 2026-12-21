import { and, asc, eq, gt, gte, inArray, lt, or, sql } from "drizzle-orm";
import type { FloodStatus } from "../../../shared/hydrometry";
import type { Database } from "../../platform/cloudflare/db";
import {
	pushDispatchState,
	type PushDispatchStateRow,
	pushSubscriptions,
	type PushSubscriptionRow,
} from "./notifications.schema";

export const MAX_CONSECUTIVE_PUSH_FAILURES = 5;
const FOLLOW_UP_SESSION_CHUNK_SIZE = 50;

export interface UpsertPushSubscriptionInput {
	id: string;
	endpoint: string;
	p256dh: string;
	auth: string;
	expirationTime: string | null;
	actorSessionHash: string | null;
	userAgent: string | null;
	markerFollowUpsEnabled?: boolean;
	nowIso: string;
}

export interface ClaimDispatchStateInput {
	key: string;
	stationId: string;
	observedAt: string;
	floodStatus: FloodStatus;
	dispatchedAt: string;
	updatedAt: string;
	allowOverwriteFromFallbackCooldownOverride?: boolean;
}

export function createNotificationsRepository(db: Database) {
	return {
		async upsertSubscription(
			input: UpsertPushSubscriptionInput,
		): Promise<PushSubscriptionRow> {
			const updateSet: {
				p256dh: string;
				auth: string;
				expirationTime: string | null;
				actorSessionHash: string | null;
				userAgent: string | null;
				updatedAt: string;
				consecutiveFailures: number;
				markerFollowUpsEnabled?: boolean;
			} = {
				p256dh: input.p256dh,
				auth: input.auth,
				expirationTime: input.expirationTime,
				actorSessionHash: input.actorSessionHash,
				userAgent: input.userAgent,
				updatedAt: input.nowIso,
				consecutiveFailures: 0,
			};
			if (input.markerFollowUpsEnabled !== undefined) {
				updateSet.markerFollowUpsEnabled = input.markerFollowUpsEnabled;
			}
			const [row] = await db
				.insert(pushSubscriptions)
				.values({
					id: input.id,
					endpoint: input.endpoint,
					p256dh: input.p256dh,
					auth: input.auth,
					expirationTime: input.expirationTime,
					actorSessionHash: input.actorSessionHash,
					userAgent: input.userAgent,
					markerFollowUpsEnabled: input.markerFollowUpsEnabled ?? true,
					createdAt: input.nowIso,
					updatedAt: input.nowIso,
					lastNotifiedAt: null,
					consecutiveFailures: 0,
				})
				.onConflictDoUpdate({
					target: pushSubscriptions.endpoint,
					set: updateSet,
				})
				.returning();
			return row;
		},

		async deleteByEndpoint(endpoint: string): Promise<number> {
			const deleted = await db
				.delete(pushSubscriptions)
				.where(eq(pushSubscriptions.endpoint, endpoint))
				.returning({ id: pushSubscriptions.id });
			return deleted.length;
		},

		async deleteByIds(ids: readonly string[]): Promise<number> {
			if (ids.length === 0) {
				return 0;
			}
			const deleted = await db
				.delete(pushSubscriptions)
				.where(inArray(pushSubscriptions.id, [...ids]))
				.returning({ id: pushSubscriptions.id });
			return deleted.length;
		},

		async listSubscriptionIdsBatch(
			afterId: string | null,
			limit: number,
		): Promise<string[]> {
			const rows = await db
				.select({ id: pushSubscriptions.id })
				.from(pushSubscriptions)
				.where(
					afterId === null ? undefined : gt(pushSubscriptions.id, afterId),
				)
				.orderBy(asc(pushSubscriptions.id))
				.limit(limit);
			return rows.map((row) => row.id);
		},

		async getSubscriptionsByIds(
			ids: readonly string[],
		): Promise<PushSubscriptionRow[]> {
			if (ids.length === 0) {
				return [];
			}
			return db
				.select()
				.from(pushSubscriptions)
				.where(inArray(pushSubscriptions.id, [...ids]));
		},

		async listFollowUpSubscriptionIdsBySessionHashes(
			sessionHashes: readonly string[],
		): Promise<Map<string, string[]>> {
			const result = new Map<string, string[]>();
			const uniqueHashes = Array.from(
				new Set(sessionHashes.filter((hash) => hash.length > 0)),
			);
			for (
				let offset = 0;
				offset < uniqueHashes.length;
				offset += FOLLOW_UP_SESSION_CHUNK_SIZE
			) {
				const chunk = uniqueHashes.slice(
					offset,
					offset + FOLLOW_UP_SESSION_CHUNK_SIZE,
				);
				const rows = await db
					.select({
						id: pushSubscriptions.id,
						actorSessionHash: pushSubscriptions.actorSessionHash,
					})
					.from(pushSubscriptions)
					.where(
						and(
							inArray(pushSubscriptions.actorSessionHash, chunk),
							eq(pushSubscriptions.markerFollowUpsEnabled, true),
						),
					)
					.orderBy(asc(pushSubscriptions.id));
				for (const row of rows) {
					if (!row.actorSessionHash) {
						continue;
					}
					const existing = result.get(row.actorSessionHash) ?? [];
					existing.push(row.id);
					result.set(row.actorSessionHash, existing);
				}
			}
			return result;
		},

		async markSubscriptionsSuccess(
			ids: readonly string[],
			notifiedAt: string,
		): Promise<void> {
			if (ids.length === 0) {
				return;
			}
			await db
				.update(pushSubscriptions)
				.set({
					lastNotifiedAt: notifiedAt,
					consecutiveFailures: 0,
					updatedAt: notifiedAt,
				})
				.where(inArray(pushSubscriptions.id, [...ids]));
		},

		async incrementSubscriptionFailures(
			ids: readonly string[],
			nowIso: string,
		): Promise<number> {
			if (ids.length === 0) {
				return 0;
			}
			await db
				.update(pushSubscriptions)
				.set({
					consecutiveFailures: sql`${pushSubscriptions.consecutiveFailures} + 1`,
					updatedAt: nowIso,
				})
				.where(inArray(pushSubscriptions.id, [...ids]));

			const purged = await db
				.delete(pushSubscriptions)
				.where(
					and(
						inArray(pushSubscriptions.id, [...ids]),
						gte(
							pushSubscriptions.consecutiveFailures,
							MAX_CONSECUTIVE_PUSH_FAILURES,
						),
					),
				)
				.returning({ id: pushSubscriptions.id });
			return purged.length;
		},

		async getDispatchState(key: string): Promise<PushDispatchStateRow | null> {
			const [row] = await db
				.select()
				.from(pushDispatchState)
				.where(eq(pushDispatchState.key, key))
				.limit(1);
			return row ?? null;
		},

		async claimDispatchState(
			input: ClaimDispatchStateInput,
		): Promise<boolean> {
			const inserted = await db
				.insert(pushDispatchState)
				.values({
					key: input.key,
					stationId: input.stationId,
					observedAt: input.observedAt,
					floodStatus: input.floodStatus,
					dispatchedAt: input.dispatchedAt,
					updatedAt: input.updatedAt,
				})
				.onConflictDoNothing({ target: pushDispatchState.key })
				.returning({ key: pushDispatchState.key });
			if (inserted.length > 0) {
				return true;
			}

			const updated = await db
				.update(pushDispatchState)
				.set({
					stationId: input.stationId,
					observedAt: input.observedAt,
					floodStatus: input.floodStatus,
					dispatchedAt: input.dispatchedAt,
					updatedAt: input.updatedAt,
				})
				.where(
					and(
						eq(pushDispatchState.key, input.key),
						or(
							sql`${pushDispatchState.stationId} != ${input.stationId}`,
							lt(pushDispatchState.observedAt, input.observedAt),
						),
					),
				)
				.returning({ key: pushDispatchState.key });
			return updated.length > 0;
		},
	};
}

export type NotificationsRepository = ReturnType<
	typeof createNotificationsRepository
>;
