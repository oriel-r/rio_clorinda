import { and, eq, gte, lt, sql } from "drizzle-orm";
import type { Database } from "../../platform/cloudflare/db";
import {
	ACTIVITY_RETENTION_MS,
	DAY_MS,
	HOUR_MS,
	MINUTE_MS,
	SESSION_RETENTION_MS,
	type ActorActivityKind,
	type ActorWindowCounts,
} from "../../core/report-risk";
import { actorActivity, actorSessions } from "./actor.schema";

export interface ActorSessionsState {
	firstSeenAt: number;
	captchaUntil: number | null;
}

export function createActorRepository(db: Database) {
	return {
		async getSessionState(
			sessionHash: string,
		): Promise<ActorSessionsState | null> {
			const [row] = await db
				.select({
					firstSeenAt: actorSessions.firstSeenAt,
					captchaUntil: actorSessions.captchaUntil,
				})
				.from(actorSessions)
				.where(eq(actorSessions.sessionHash, sessionHash))
				.limit(1);
			return row ?? null;
		},

		async recordActivity(input: {
			sessionHash: string;
			ipHash: string | null;
			kind: ActorActivityKind;
			amount: number;
			firstSeenAt: number;
			now: number;
		}): Promise<void> {
			const insertActivity = db.insert(actorActivity).values({
				sessionHash: input.sessionHash,
				ipHash: input.ipHash,
				kind: input.kind,
				amount: input.amount,
				createdAt: input.now,
			});
			const touchSession = db
				.insert(actorSessions)
				.values({
					sessionHash: input.sessionHash,
					firstSeenAt: input.firstSeenAt,
					updatedAt: input.now,
				})
				.onConflictDoUpdate({
					target: actorSessions.sessionHash,
					set: { updatedAt: input.now },
				});
			const statements = [insertActivity, touchSession];
			await db.batch(
				statements as [
					(typeof statements)[number],
					...(typeof statements)[number][],
				],
			);
		},

		async grantCaptcha(input: {
			sessionHash: string;
			firstSeenAt: number;
			captchaUntil: number;
			now: number;
		}): Promise<void> {
			await db
				.insert(actorSessions)
				.values({
					sessionHash: input.sessionHash,
					firstSeenAt: input.firstSeenAt,
					captchaUntil: input.captchaUntil,
					updatedAt: input.now,
				})
				.onConflictDoUpdate({
					target: actorSessions.sessionHash,
					set: {
						captchaUntil: input.captchaUntil,
						updatedAt: input.now,
					},
				});
		},

		async getWindowCounts(input: {
			kind: ActorActivityKind;
			sessionHash: string;
			ipHash: string | null;
			now: number;
		}): Promise<ActorWindowCounts> {
			const cutoff10m = input.now - 10 * MINUTE_MS;
			const cutoff1h = input.now - HOUR_MS;
			const cutoff24h = input.now - DAY_MS;

			const [sessionRow] = await db
				.select({
					session10m: sql<number>`COALESCE(SUM(CASE WHEN ${actorActivity.createdAt} >= ${cutoff10m} THEN ${actorActivity.amount} ELSE 0 END), 0)`,
					session1h: sql<number>`COALESCE(SUM(CASE WHEN ${actorActivity.createdAt} >= ${cutoff1h} THEN ${actorActivity.amount} ELSE 0 END), 0)`,
					session24h: sql<number>`COALESCE(SUM(CASE WHEN ${actorActivity.createdAt} >= ${cutoff24h} THEN ${actorActivity.amount} ELSE 0 END), 0)`,
					oldestSession24h: sql<number | null>`MIN(CASE WHEN ${actorActivity.createdAt} >= ${cutoff24h} THEN ${actorActivity.createdAt} ELSE NULL END)`,
				})
				.from(actorActivity)
				.where(
					and(
						eq(actorActivity.sessionHash, input.sessionHash),
						eq(actorActivity.kind, input.kind),
						gte(actorActivity.createdAt, cutoff24h),
					),
				);

			let ip1h = 0;
			let ip24h = 0;
			let oldestIp24h: number | null = null;
			if (input.ipHash) {
				const [ipRow] = await db
					.select({
						ip1h: sql<number>`COALESCE(SUM(CASE WHEN ${actorActivity.createdAt} >= ${cutoff1h} THEN ${actorActivity.amount} ELSE 0 END), 0)`,
						ip24h: sql<number>`COALESCE(SUM(CASE WHEN ${actorActivity.createdAt} >= ${cutoff24h} THEN ${actorActivity.amount} ELSE 0 END), 0)`,
						oldestIp24h: sql<number | null>`MIN(CASE WHEN ${actorActivity.createdAt} >= ${cutoff24h} THEN ${actorActivity.createdAt} ELSE NULL END)`,
					})
					.from(actorActivity)
					.where(
						and(
							eq(actorActivity.ipHash, input.ipHash),
							eq(actorActivity.kind, input.kind),
							gte(actorActivity.createdAt, cutoff24h),
						),
					);
				ip1h = Number(ipRow?.ip1h ?? 0);
				ip24h = Number(ipRow?.ip24h ?? 0);
				oldestIp24h =
					ipRow?.oldestIp24h === null || ipRow?.oldestIp24h === undefined
						? null
						: Number(ipRow.oldestIp24h);
			}

			return {
				session10m: Number(sessionRow?.session10m ?? 0),
				session1h: Number(sessionRow?.session1h ?? 0),
				session24h: Number(sessionRow?.session24h ?? 0),
				ip1h,
				ip24h,
				oldestSession24h:
					sessionRow?.oldestSession24h === null ||
					sessionRow?.oldestSession24h === undefined
						? null
						: Number(sessionRow.oldestSession24h),
				oldestIp24h,
			};
		},

		async cleanup(now: number): Promise<void> {
			await db
				.delete(actorActivity)
				.where(lt(actorActivity.createdAt, now - ACTIVITY_RETENTION_MS));
			await db
				.delete(actorSessions)
				.where(lt(actorSessions.updatedAt, now - SESSION_RETENTION_MS));
		},
	};
}

export type ActorRepository = ReturnType<typeof createActorRepository>;
