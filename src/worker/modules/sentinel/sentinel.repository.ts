import { and, desc, eq, gte, inArray, isNull, lt, lte, or } from "drizzle-orm";
import type { SentinelSensor } from "../../../shared/sentinel";
import type { Database } from "../../platform/cloudflare/db";
import {
	type NewSentinelScanRow,
	sentinelScans,
	type SentinelScanRow,
	sentinelSourceState,
	type SentinelSourceStateRow,
} from "./sentinel.schema";

export interface SentinelRepositoryOptions {
	db: Database;
}

export function createSentinelRepository(options: SentinelRepositoryOptions) {
	const { db } = options;

	return {
		async listRecentScans(cutoffIso: string): Promise<SentinelScanRow[]> {
			return db
				.select()
				.from(sentinelScans)
				.where(gte(sentinelScans.capturedAt, cutoffIso))
				.orderBy(desc(sentinelScans.capturedAt), desc(sentinelScans.id));
		},

		async findScanById(id: string): Promise<SentinelScanRow | null> {
			const rows = await db
				.select()
				.from(sentinelScans)
				.where(eq(sentinelScans.id, id))
				.limit(1);
			return rows[0] ?? null;
		},

		async findExistingSceneIds(
			sceneIds: readonly string[],
		): Promise<Set<string>> {
			if (sceneIds.length === 0) {
				return new Set();
			}
			const rows = await db
				.select({ sceneId: sentinelScans.sceneId })
				.from(sentinelScans)
				.where(inArray(sentinelScans.sceneId, [...sceneIds]));
			return new Set(rows.map((row) => row.sceneId));
		},

		async upsertScan(row: NewSentinelScanRow): Promise<void> {
			await db
				.insert(sentinelScans)
				.values(row)
				.onConflictDoNothing();
		},

		async listExpiredScans(cutoffIso: string): Promise<SentinelScanRow[]> {
			return db
				.select()
				.from(sentinelScans)
				.where(lt(sentinelScans.capturedAt, cutoffIso));
		},

		async deleteScansByIds(ids: readonly string[]): Promise<void> {
			if (ids.length === 0) {
				return;
			}
			await db.delete(sentinelScans).where(inArray(sentinelScans.id, [...ids]));
		},

		async getAllSourceStates(): Promise<SentinelSourceStateRow[]> {
			return db.select().from(sentinelSourceState);
		},

		async claimSourceLease(input: {
			sourceId: SentinelSensor;
			owner: string;
			nowIso: string;
			leaseExpiresAtIso: string;
			ignoreNextAttempt?: boolean;
		}): Promise<SentinelSourceStateRow | null> {
			await db
				.insert(sentinelSourceState)
				.values({
					sourceId: input.sourceId,
					consecutiveFailures: 0,
					updatedAt: input.nowIso,
				})
				.onConflictDoNothing();

			const conditions = [
				eq(sentinelSourceState.sourceId, input.sourceId),
				or(
					isNull(sentinelSourceState.leaseExpiresAt),
					lte(sentinelSourceState.leaseExpiresAt, input.nowIso),
				),
			];
			if (!input.ignoreNextAttempt) {
				conditions.push(
					or(
						isNull(sentinelSourceState.nextAttemptAt),
						lte(sentinelSourceState.nextAttemptAt, input.nowIso),
					),
				);
			}

			const rows = await db
				.update(sentinelSourceState)
				.set({
					leaseOwner: input.owner,
					leaseExpiresAt: input.leaseExpiresAtIso,
					updatedAt: input.nowIso,
				})
				.where(and(...conditions))
				.returning();
			return rows[0] ?? null;
		},

		async releaseSourceLease(input: {
			sourceId: SentinelSensor;
			owner: string;
			nowIso: string;
			succeeded: boolean;
			consecutiveFailures: number;
			nextAttemptAtIso: string;
			lastError: string | null;
		}): Promise<void> {
			await db
				.update(sentinelSourceState)
				.set({
					leaseOwner: null,
					leaseExpiresAt: null,
					lastAttemptAt: input.nowIso,
					...(input.succeeded ? { lastSuccessAt: input.nowIso } : {}),
					consecutiveFailures: input.consecutiveFailures,
					nextAttemptAt: input.nextAttemptAtIso,
					lastError: input.lastError,
					updatedAt: input.nowIso,
				})
				.where(
					and(
						eq(sentinelSourceState.sourceId, input.sourceId),
						eq(sentinelSourceState.leaseOwner, input.owner),
					),
				);
		},
	};
}

export type SentinelRepository = ReturnType<typeof createSentinelRepository>;
